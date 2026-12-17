#!/usr/bin/env python3
"""Outbound-only poller for signed, human-approved WareHub360 releases."""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

try:
    import fcntl
except ImportError:  # Keep local validation runnable on Windows.
    fcntl = None
    import msvcrt

if __package__:
    from .deploy import DeployError, Deployer
else:
    from deploy import DeployError, Deployer


TAG_RE = re.compile(r"^warehub360-approved-([1-9][0-9]*)-([1-9][0-9]*)$")
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
DIGEST_RE = re.compile(r"^ghcr\.io/[a-z0-9_.-]+/warehub360-(api|web|kafka)@sha256:[0-9a-f]{64}$")
MANIFEST_ASSET = "release-manifest.json"
SIGNATURE_ASSET = "release-manifest.sig"
MAX_AGE_SECONDS = 24 * 60 * 60


class ReleaseAgent:
    def __init__(
        self,
        *,
        repository: str,
        public_key: Path,
        state_file: Path,
        fetch_releases: Callable[[], list[dict]],
        fetch_asset: Callable[[dict], bytes],
        deployment_config: dict,
        signature_verifier: Callable[[bytes, bytes], bool] | None = None,
        verify_commit: Callable[[str], bool] | None = None,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        preflight: Callable[[dict], None] | None = None,
        deploy: Callable[[dict], None] | None = None,
    ):
        self.repository = repository.lower()
        self.public_key = Path(public_key)
        self.state_file = Path(state_file)
        self.fetch_releases = fetch_releases
        self.fetch_asset = fetch_asset
        self.deployment_config = deployment_config
        self.signature_verifier = signature_verifier or self.verify_openssl
        self.verify_commit = verify_commit or (lambda _sha: True)
        self.clock = clock
        self.preflight = preflight or self.preflight_manifest
        self.deploy = deploy or self.deploy_manifest

    def verify_openssl(self, payload: bytes, signature: bytes) -> bool:
        if not self.public_key.is_file():
            raise DeployError("trusted release manifest public key is missing")
        with tempfile.TemporaryDirectory(prefix="release-verify-") as directory:
            payload_path = Path(directory) / "manifest.json"
            signature_path = Path(directory) / "manifest.sig"
            payload_path.write_bytes(payload)
            signature_path.write_bytes(signature)
            try:
                result = subprocess.run(
                    ["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(self.public_key), "-rawin", "-in", str(payload_path), "-sigfile", str(signature_path)],
                    check=False, capture_output=True, timeout=20,
                )
            except (OSError, subprocess.TimeoutExpired) as exc:
                raise DeployError("OpenSSL signature verification is unavailable or timed out") from exc
            return result.returncode == 0

    def asset(self, release: dict, name: str) -> dict:
        matches = [asset for asset in release.get("assets", []) if asset.get("name") == name]
        if len(matches) != 1:
            raise DeployError(f"approved release must contain exactly one {name} asset")
        return matches[0]

    @staticmethod
    def parse_time(value: str) -> datetime:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if result.tzinfo is None or result.utcoffset() is None:
            raise ValueError("timestamp must include timezone")
        return result.astimezone(timezone.utc)

    def validate_manifest(self, release: dict, payload: bytes, signature: bytes, tag_run_id: int, tag_attempt: int) -> dict:
        try:
            manifest = json.loads(payload)
            canonical = json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode("utf-8")
            if canonical != payload:
                raise ValueError("manifest is not canonical JSON")
            issued = self.parse_time(manifest["issued_at"])
            expires = self.parse_time(manifest["expires_at"])
            now = self.clock().astimezone(timezone.utc)
            age = (now - issued).total_seconds()
            if age < 0 or age > MAX_AGE_SECONDS or expires <= now or (expires - issued).total_seconds() > MAX_AGE_SECONDS:
                raise ValueError("manifest is expired or outside its validity window")
            images = manifest["images"]
            if not isinstance(images, dict) or set(images) != {"api", "web", "kafka"}:
                raise ValueError("manifest must contain all production images")
            owner = self.repository.split("/", 1)[0]
            for name, image in images.items():
                match = DIGEST_RE.fullmatch(image) if isinstance(image, str) else None
                if not match or match.group(1) != name or not image.startswith(f"ghcr.io/{owner}/"):
                    raise ValueError("image digest reference is invalid")
            manifest_repository = manifest.get("repository")
            if (
                manifest.get("schema") != "warehub360.release.v1"
                or not isinstance(manifest_repository, str)
                or manifest_repository.lower() != self.repository
                or not SHA_RE.fullmatch(manifest.get("release_sha", ""))
                or type(manifest.get("run_id")) is not int
                or manifest["run_id"] != tag_run_id
                or type(manifest.get("run_attempt")) is not int
                or manifest["run_attempt"] != tag_attempt
                or release.get("draft") is True
                or release.get("prerelease") is True
            ):
                raise ValueError("release metadata does not match the signed manifest")
            if not self.signature_verifier(payload, signature):
                raise ValueError("release manifest signature is invalid")
            return manifest
        except DeployError:
            raise
        except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise DeployError(f"approved release manifest rejected: {exc}") from exc

    def last_run_id(self) -> int:
        if not self.state_file.exists():
            return 0
        try:
            state = json.loads(self.state_file.read_text(encoding="utf-8"))
            value = state["last_consumed_run_id"]
            if not isinstance(value, int) or value < 0:
                raise ValueError("invalid replay watermark")
            return value
        except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
            raise DeployError("release replay state is invalid; refusing to poll") from exc

    def consume(self, run_id: int, attempt: int) -> None:
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        data = json.dumps({"last_consumed_run_id": run_id, "run_attempt": attempt}, sort_keys=True).encode("utf-8")
        fd, temp_name = tempfile.mkstemp(prefix=".release-state-", dir=self.state_file.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.chmod(temp_name, 0o600)
            os.replace(temp_name, self.state_file)
            if os.name == "posix":
                directory_fd = os.open(self.state_file.parent, os.O_RDONLY)
                try:
                    os.fsync(directory_fd)
                finally:
                    os.close(directory_fd)
        finally:
            Path(temp_name).unlink(missing_ok=True)

    def poll_once(self) -> bool:
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        lock_path = self.state_file.with_suffix(self.state_file.suffix + ".lock")
        with lock_path.open("a+") as lock:
            try:
                if fcntl is not None:
                    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                else:
                    lock.seek(0, os.SEEK_END)
                    if lock.tell() == 0:
                        lock.write("0")
                        lock.flush()
                    lock.seek(0)
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            except BlockingIOError:
                return False
            return self._poll_locked()

    def _poll_locked(self) -> bool:
        candidates = []
        for release in self.fetch_releases():
            match = TAG_RE.fullmatch(str(release.get("tag_name", "")))
            if match and release.get("draft") is not True:
                candidates.append((int(match.group(1)), int(match.group(2)), release))
        if not candidates:
            return False
        run_id, attempt, release = max(candidates, key=lambda entry: (entry[0], entry[1]))
        if run_id <= self.last_run_id():
            return False
        payload = self.fetch_asset(self.asset(release, MANIFEST_ASSET))
        signature = self.fetch_asset(self.asset(release, SIGNATURE_ASSET))
        manifest = self.validate_manifest(release, payload, signature, run_id, attempt)
        if not self.verify_commit(manifest["release_sha"]):
            raise DeployError("release commit is missing or is no longer an ancestor of main")
        self.preflight(manifest)
        # Consume authorization before deployment. A failed or interrupted run requires a new human approval.
        self.consume(run_id, attempt)
        self.deploy(manifest)
        return True

    def deploy_manifest(self, manifest: dict) -> None:
        self.make_deployer(manifest).execute()

    def make_deployer(self, manifest: dict) -> Deployer:
        config = self.deployment_config
        args = argparse.Namespace(
            release_sha=manifest["release_sha"],
            api_image=manifest["images"]["api"],
            web_image=manifest["images"]["web"],
            kafka_image=manifest["images"]["kafka"],
            host_config_dir=config["host_config_dir"],
            env_file=config["env_file"],
            compose_file=config["compose_file"],
            nginx_template=config["nginx_template"],
            state_dir=config["state_dir"],
            readiness_file=config["readiness_file"],
            dry_run=False,
            simulate_failure=None,
        )
        return Deployer(args)

    def preflight_manifest(self, manifest: dict) -> None:
        self.make_deployer(manifest).validate_inputs()


def api_get(url: str) -> dict | list:
    request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "WareHub360-release-agent"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read())
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise DeployError(f"GitHub release poll failed; no deployment attempted: {exc}") from exc


def build_agent(config_path: Path) -> tuple[ReleaseAgent, int]:
    config = json.loads(config_path.read_text(encoding="utf-8"))
    repository = config["repository"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise DeployError("agent config repository must be owner/name")
    api_base = config.get("api_base", "https://api.github.com").rstrip("/")
    releases_url = f"{api_base}/repos/{repository}/releases?per_page=100"

    def fetch_releases() -> list[dict]:
        value = api_get(releases_url)
        if not isinstance(value, list):
            raise DeployError("GitHub releases response is invalid")
        return value

    def verify_commit(release_sha: str) -> bool:
        comparison = api_get(f"{api_base}/repos/{repository}/compare/{release_sha}...main")
        return isinstance(comparison, dict) and comparison.get("status") in {"ahead", "identical"}

    def fetch_asset(asset: dict) -> bytes:
        url = asset.get("browser_download_url")
        if not isinstance(url, str) or not url.startswith("https://github.com/"):
            raise DeployError("release asset URL is not an expected GitHub HTTPS URL")
        if not isinstance(asset.get("size"), int) or asset["size"] < 1 or asset["size"] > 1024 * 1024:
            raise DeployError("release manifest asset exceeds its allowed size")
        request = urllib.request.Request(url, headers={"User-Agent": "WareHub360-release-agent"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                data = response.read(1024 * 1024 + 1)
                if len(data) > 1024 * 1024:
                    raise DeployError("release manifest asset exceeds its allowed size")
                return data
        except (urllib.error.URLError, TimeoutError) as exc:
            raise DeployError(f"release asset download failed; no deployment attempted: {exc}") from exc

    deployment = config["deployment"]
    agent = ReleaseAgent(
        repository=repository,
        public_key=Path(config["manifest_public_key"]),
        state_file=Path(config["replay_state_file"]),
        fetch_releases=fetch_releases,
        fetch_asset=fetch_asset,
        deployment_config=deployment,
        verify_commit=verify_commit,
    )
    interval = int(config.get("poll_seconds", 60))
    if interval < 15 or interval > 3600:
        raise DeployError("poll_seconds must be between 15 and 3600")
    return agent, interval


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True)
    args = parser.parse_args()
    try:
        agent, interval = build_agent(Path(args.config))
        while True:
            try:
                if agent.poll_once():
                    print("Approved release deployed successfully", flush=True)
            except DeployError as exc:
                print(f"Release rejected or deployment blocked: {exc}", file=sys.stderr, flush=True)
            time.sleep(interval)
    except (DeployError, OSError, KeyError, ValueError, json.JSONDecodeError) as exc:
        print(f"DEPLOYMENT AGENT STOPPED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
