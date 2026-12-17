#!/usr/bin/env python3
"""Guarded Compose deployer invoked only by the verified Lightsail release agent."""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

try:
    import fcntl
except ImportError:  # Keep failure-path tests runnable on the Windows dev machine.
    fcntl = None
    import msvcrt


SHA_RE = re.compile(r"^[0-9a-f]{40}$")
IMAGE_RE = re.compile(r"^ghcr\.io/[a-z0-9_.-]+/[a-z0-9_.-]+@sha256:[0-9a-f]{64}$")
REQUIRED_SERVICES = {"business-db", "kafka", "business-service", "frontend", "nginx"}
SECRET_FILES = ("postgres_password", "database_url", "email_host_password", "gemini_api_key")


class DeployError(RuntimeError):
    pass


def parse_env(path: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        result[key.strip()] = value.strip().strip("'\"")
    return result


def run_command(command: list[str], *, env: dict[str, str] | None = None, timeout: int = 120) -> str:
    try:
        completed = subprocess.run(command, check=False, text=True, capture_output=True, env=env, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise DeployError(f"Command timed out after {timeout}s: {' '.join(command)}") from exc
    if completed.returncode:
        detail = (completed.stderr or completed.stdout).strip()[-2000:]
        raise DeployError(f"Command failed ({completed.returncode}): {' '.join(command)}\n{detail}")
    return completed.stdout.strip()


def write_temp(state_dir: Path, prefix: str, data: bytes) -> Path:
    fd, temp_name = tempfile.mkstemp(prefix=prefix, dir=state_dir)
    with os.fdopen(fd, "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    return Path(temp_name)


def atomic_write(target: Path, data: bytes, prefix: str) -> None:
    temp_path = write_temp(target.parent, prefix, data)
    try:
        os.replace(temp_path, target)
    finally:
        temp_path.unlink(missing_ok=True)


class Deployer:
    def __init__(self, args: argparse.Namespace, runner: Callable[..., str] = run_command, sleeper: Callable[[float], None] = time.sleep):
        self.args = args
        self.run = runner
        self.sleep = sleeper
        self.host_config = Path(args.host_config_dir).resolve()
        self.env_file = Path(args.env_file).resolve()
        self.compose_file = Path(args.compose_file).resolve()
        self.nginx_template = Path(args.nginx_template).resolve()
        self.state_dir = Path(args.state_dir).resolve()
        self.readiness_file = Path(args.readiness_file).resolve()
        self.images = {"API_IMAGE": args.api_image, "WEB_IMAGE": args.web_image, "KAFKA_IMAGE": args.kafka_image}

    def validate_inputs(self) -> dict[str, str]:
        if not SHA_RE.fullmatch(self.args.release_sha):
            raise DeployError("release SHA must be a full lowercase 40-character commit hash")
        if not all(IMAGE_RE.fullmatch(image) for image in self.images.values()):
            raise DeployError("all application images must be GHCR references pinned by sha256 digest")
        if not self.compose_file.is_file() or not self.env_file.is_file() or not self.nginx_template.is_file():
            raise DeployError("compose file, production environment file, and Nginx template must exist")
        if not self.state_dir.is_dir():
            raise DeployError("deployment state directory must be pre-created by the host administrator")
        host_env = parse_env(self.env_file)
        if not host_env.get("BUSINESS_DB_VOLUME") or not host_env.get("MEDIA_VOLUME"):
            raise DeployError("production env must pin the existing BUSINESS_DB_VOLUME and MEDIA_VOLUME")
        if not host_env.get("KAFKA_DATA_VOLUME") or not host_env.get("ACME_WEBROOT_VOLUME"):
            raise DeployError("production env must pin the existing KAFKA_DATA_VOLUME and ACME_WEBROOT_VOLUME")
        if not host_env.get("HOST_CONFIG_DIR") or Path(host_env["HOST_CONFIG_DIR"]).resolve() != self.host_config:
            raise DeployError("HOST_CONFIG_DIR in production env must equal the configured persistent host directory")
        tls_dir = Path(host_env.get("TLS_CERT_DIR", ""))
        hostname = host_env.get("PUBLIC_HOST", "")
        if not tls_dir.is_absolute() or not tls_dir.is_dir() or not hostname:
            raise DeployError("TLS_CERT_DIR and PUBLIC_HOST must identify the existing certificate location")
        if not (tls_dir / "live" / hostname / "fullchain.pem").is_file() or not (tls_dir / "live" / hostname / "privkey.pem").is_file():
            raise DeployError("existing TLS certificate and private key must be present; deployment will not issue or replace them")
        for secret in SECRET_FILES:
            path = self.host_config / "deploy" / "secrets" / secret
            if not path.is_file():
                raise DeployError(f"required host secret file is missing: {path}")
        if not self.readiness_file.is_file():
            raise DeployError("verified backup and migration readiness attestation is required")
        try:
            readiness = json.loads(self.readiness_file.read_text(encoding="utf-8"))
            reviewed = self.parse_utc(readiness["reviewed_at"])
            backup_created = self.parse_utc(readiness["backup_created_at"])
            migration_rehearsed = self.parse_utc(readiness["migration_rehearsed_at"])
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise DeployError("readiness attestation is invalid") from exc
        age_seconds = (datetime.now(timezone.utc) - reviewed.astimezone(timezone.utc)).total_seconds()
        backup_age = (datetime.now(timezone.utc) - backup_created.astimezone(timezone.utc)).total_seconds()
        rehearsal_age = (datetime.now(timezone.utc) - migration_rehearsed.astimezone(timezone.utc)).total_seconds()
        if (
            readiness.get("release_sha") != self.args.release_sha
            or readiness.get("backup_verified") is not True
            or not self.is_off_host_uri(readiness.get("backup_uri"))
            or not re.fullmatch(r"[0-9a-f]{64}", str(readiness.get("backup_sha256", "")))
            or readiness.get("migration_rehearsed") is not True
            or not self.is_off_host_uri(readiness.get("migration_evidence_uri"))
            or not re.fullmatch(r"[0-9a-f]{64}", str(readiness.get("migration_evidence_sha256", "")))
            or age_seconds < 0
            or age_seconds > 24 * 60 * 60
            or backup_age < 0
            or backup_age > 24 * 60 * 60
            or rehearsal_age < 0
            or rehearsal_age > 7 * 24 * 60 * 60
        ):
            raise DeployError("readiness attestation must bind this release to a verified backup under 24 hours old and a migration rehearsal under 7 days old")
        self.verify_attestation(readiness)
        release_file = self.state_dir / "release.env"
        last_good_file = self.state_dir / "last-good.json"
        if not release_file.is_file() or not last_good_file.is_file():
            raise DeployError("initial safe rollback baseline is missing; record the current image digests before enabling CD")
        try:
            baseline = json.loads(last_good_file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise DeployError("last-good deployment record is invalid") from exc
        if not all(IMAGE_RE.fullmatch(str(baseline.get(key, ""))) for key in self.images):
            raise DeployError("last-good record must contain digest-pinned API, web, and Kafka images")
        active_release = parse_env(release_file)
        if any(active_release.get(key) != str(baseline[key]) for key in self.images):
            raise DeployError("release.env does not match the recorded last-good image digests")
        if active_release.get("NGINX_TEMPLATE_FILE") != baseline.get("nginx_template") or not Path(str(baseline.get("nginx_template", ""))).is_file():
            raise DeployError("last-good Nginx template path is missing or differs from the release manifest")
        return host_env

    @staticmethod
    def parse_utc(value: str) -> datetime:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None or parsed.utcoffset() is None:
            raise ValueError("timestamp must include a timezone")
        return parsed

    @staticmethod
    def is_off_host_uri(value: object) -> bool:
        return isinstance(value, str) and (value.startswith("s3://") or value.startswith("https://"))

    def verify_attestation(self, readiness: dict) -> None:
        public_key = self.host_config / "cd-attestation.pub"
        if not public_key.is_file():
            raise DeployError("trusted attestation public key is missing from host config")
        signature_value = readiness.get("signature")
        if not isinstance(signature_value, str):
            raise DeployError("backup and migration attestation must be signed")
        try:
            signature = base64.b64decode(signature_value, validate=True)
        except ValueError as exc:
            raise DeployError("attestation signature is not valid base64") from exc
        payload = json.dumps({key: value for key, value in readiness.items() if key != "signature"}, sort_keys=True, separators=(",", ":")).encode("utf-8")
        with tempfile.TemporaryDirectory(prefix="attestation-", dir=self.state_dir) as temp_dir:
            payload_path = Path(temp_dir) / "payload.json"
            signature_path = Path(temp_dir) / "signature.bin"
            payload_path.write_bytes(payload)
            signature_path.write_bytes(signature)
            try:
                self.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", str(public_key), "-rawin", "-in", str(payload_path), "-sigfile", str(signature_path)], timeout=20)
            except DeployError as exc:
                raise DeployError("signed backup and migration attestation verification failed") from exc

    def compose(self, release_env: Path) -> list[str]:
        return [
            "docker", "compose", "--project-directory", str(self.compose_file.parent),
            "--env-file", str(self.env_file), "--env-file", str(release_env),
            "-f", str(self.compose_file),
        ]

    def compose_config(self, release_env: Path) -> dict:
        output = self.run(self.compose(release_env) + ["config", "--format", "json"])
        try:
            return json.loads(output)
        except ValueError as exc:
            raise DeployError("Compose did not return valid resolved configuration") from exc

    def check_volumes(self, config: dict) -> dict[str, str]:
        volumes = config.get("volumes", {})
        if not volumes:
            raise DeployError("resolved production Compose config has no persistent volumes")
        names = {key: value.get("name", key) for key, value in volumes.items()}
        required = {"business-db-data", "media-uploads", "kafka-data", "acme-webroot"}
        if not required.issubset(names):
            raise DeployError("resolved Compose config is missing a required persistent volume")
        for name in names.values():
            self.run(["docker", "volume", "inspect", name])
        return names

    def check_release_identity(self, config: dict, volumes: dict[str, str]) -> None:
        record = json.loads((self.state_dir / "last-good.json").read_text(encoding="utf-8"))
        previous_config = self.compose_config(self.state_dir / "release.env")
        previous_volumes = {key: value.get("name", key) for key, value in previous_config.get("volumes", {}).items()}
        if previous_volumes != record.get("volumes") or volumes != record.get("volumes"):
            raise DeployError("persistent volume mapping changed since the approved last-good baseline")
        services = config.get("services", {})
        for service, image_key in (("business-service", "API_IMAGE"), ("frontend", "WEB_IMAGE"), ("kafka", "KAFKA_IMAGE")):
            if services.get(service, {}).get("image") != self.images[image_key]:
                raise DeployError(f"Compose resolved an unexpected image for {service}")

    @staticmethod
    def release_values(images: dict[str, str], nginx_template: str) -> str:
        return "".join(f"{key}={value}\n" for key, value in images.items()) + f"NGINX_TEMPLATE_FILE={nginx_template}\n"

    def health_check(self, compose: list[str], *, attempts: int = 30) -> None:
        last_error = "health checks have not completed"
        for _ in range(attempts):
            try:
                output = self.run(compose + ["ps", "--all", "--format", "json"], timeout=15)
                entries = []
                for line in output.splitlines():
                    if line.strip():
                        try:
                            entries.extend(json.loads(line) if line.lstrip().startswith("[") else [json.loads(line)])
                        except ValueError:
                            continue
                states = {item.get("Service", item.get("service")): item for item in entries}
                if REQUIRED_SERVICES.issubset(states) and all(
                    states[name].get("State", states[name].get("state")) == "running"
                    and states[name].get("Health", states[name].get("health")) == "healthy"
                    for name in REQUIRED_SERVICES
                ):
                    self.run(compose + ["exec", "-T", "business-service", "curl", "-fsS", "http://localhost:8000/health/ready"], timeout=15)
                    self.run(compose + ["exec", "-T", "frontend", "wget", "-q", "-O", "/dev/null", "http://localhost:3000/login"], timeout=15)
                    return
                last_error = "one or more required services are not healthy"
            except DeployError as exc:
                last_error = str(exc)
            self.sleep(10)
        raise DeployError(f"production health checks timed out: {last_error}")

    def execute(self) -> None:
        lock_path = self.state_dir / ".deploy.lock"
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
            except BlockingIOError as exc:
                raise DeployError("another production deployment holds the host lock") from exc
            self.execute_locked()

    def execute_locked(self) -> None:
        host_env = self.validate_inputs()
        release_env = self.state_dir / "release.env"
        candidate = self.state_dir / f".candidate-{self.args.release_sha}.env"
        staged_template = self.state_dir / "release-templates" / self.args.release_sha / "default.conf.template"
        if self.args.dry_run:
            candidate.write_text(self.release_values(self.images, str(self.nginx_template)), encoding="utf-8")
        else:
            staged_template.parent.mkdir(parents=True, exist_ok=True)
            if staged_template.exists() and staged_template.read_bytes() != self.nginx_template.read_bytes():
                raise DeployError("an existing template for this commit SHA has different contents")
            if not staged_template.exists():
                staged_template.write_bytes(self.nginx_template.read_bytes())
            candidate.write_text(self.release_values(self.images, str(staged_template)), encoding="utf-8")
        try:
            candidate_config = self.compose_config(candidate)
            volumes = self.check_volumes(candidate_config)
            self.check_release_identity(candidate_config, volumes)
            candidate_compose = self.compose(candidate)
            commands = [
                candidate_compose + ["pull", "business-service", "frontend", "kafka"],
                candidate_compose + ["run", "--rm", "migrate"],
                candidate_compose + ["up", "-d", "--no-build", "business-db", "kafka", "business-service", "frontend", "nginx"],
            ]
            if self.args.dry_run:
                for command in commands:
                    print("DRY RUN:", " ".join(command))
                print("DRY RUN: would verify all persistent volumes, retain host config/secrets/certificates, and health-check the release")
                if self.args.simulate_failure:
                    self.simulate_failure(self.args.simulate_failure)
                return

            previous = json.loads((self.state_dir / "last-good.json").read_text(encoding="utf-8"))
            self.run(commands[0])
            self.run(commands[1], timeout=900)
            try:
                self.run(commands[2], timeout=900)
                self.health_check(candidate_compose)
            except DeployError as health_error:
                print(f"Deployment update or health failed; restoring application images only: {health_error}", file=sys.stderr)
                old_compose = self.compose(release_env)
                self.run(old_compose + ["up", "-d", "--no-build", "business-db", "kafka", "business-service", "frontend", "nginx"], timeout=900)
                self.health_check(old_compose)
                raise DeployError("new release failed during update or health checks; previous application images restored; database was not restored or downgraded") from health_error

            old_release_contents = release_env.read_bytes()
            old_manifest_contents = (self.state_dir / "last-good.json").read_bytes()
            previous["release_sha"] = self.args.release_sha
            previous.update(self.images)
            previous["nginx_template"] = str(staged_template)
            previous["volumes"] = volumes
            previous["deployed_at"] = datetime.now(timezone.utc).isoformat()
            release_temp = write_temp(self.state_dir, ".release-", candidate.read_bytes())
            manifest_temp = write_temp(self.state_dir, ".last-good-", (json.dumps(previous, sort_keys=True) + "\n").encode("utf-8"))
            try:
                os.replace(release_temp, release_env)
                os.replace(manifest_temp, self.state_dir / "last-good.json")
            except OSError:
                atomic_write(release_env, old_release_contents, ".release-restore-")
                atomic_write(self.state_dir / "last-good.json", old_manifest_contents, ".manifest-restore-")
                raise
            finally:
                release_temp.unlink(missing_ok=True)
                manifest_temp.unlink(missing_ok=True)
            print(f"Deployment {self.args.release_sha} is healthy")
        finally:
            candidate.unlink(missing_ok=True)

    def simulate_failure(self, kind: str) -> None:
        if kind == "migration":
            print("SIMULATED FAILURE: migration exits non-zero; app update and release pointer are skipped")
        elif kind == "health":
            print("SIMULATED FAILURE: readiness fails; previous digest-pinned application images are restored; database is untouched")


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--release-sha", required=True)
    result.add_argument("--api-image", required=True)
    result.add_argument("--web-image", required=True)
    result.add_argument("--kafka-image", required=True)
    result.add_argument("--host-config-dir", required=True)
    result.add_argument("--env-file", required=True)
    result.add_argument("--compose-file", required=True)
    result.add_argument("--nginx-template", required=True)
    result.add_argument("--state-dir", required=True)
    result.add_argument("--readiness-file", required=True)
    result.add_argument("--dry-run", action="store_true")
    result.add_argument("--simulate-failure", choices=("migration", "health"))
    return result


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    if args.simulate_failure and not args.dry_run:
        parser().error("failure simulation is available only with --dry-run")
    try:
        Deployer(args).execute()
    except (DeployError, OSError) as exc:
        print(f"DEPLOYMENT BLOCKED: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
