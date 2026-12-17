#!/usr/bin/env python3
"""Create the canonical payload signed by the approved production workflow."""

import argparse
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path


SHA_RE = re.compile(r"^[0-9a-f]{40}$")
DIGEST_RE = re.compile(r"^ghcr\.io/[a-z0-9_.-]+/warehub360-(api|web|kafka)@sha256:[0-9a-f]{64}$")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("repository", "release-sha", "run-id", "run-attempt", "api-image", "web-image", "kafka-image", "output"):
        parser.add_argument(f"--{name}", required=True)
    args = parser.parse_args()
    if not SHA_RE.fullmatch(args.release_sha):
        parser.error("release-sha must be a full lowercase commit SHA")
    owner = args.repository.split("/", 1)[0].lower()
    images = {"api": args.api_image, "web": args.web_image, "kafka": args.kafka_image}
    for name, image in images.items():
        match = DIGEST_RE.fullmatch(image)
        if not match or match.group(1) != name or not image.startswith(f"ghcr.io/{owner}/"):
            parser.error(f"{name} image must be this repository owner's GHCR image pinned by sha256 digest")
    run_id, attempt = int(args.run_id), int(args.run_attempt)
    if run_id < 1 or attempt < 1:
        parser.error("run-id and run-attempt must be positive integers")
    issued = datetime.now(timezone.utc)
    manifest = {
        "schema": "warehub360.release.v1",
        "repository": args.repository.lower(),
        "release_sha": args.release_sha,
        "run_id": run_id,
        "run_attempt": attempt,
        "issued_at": issued.isoformat().replace("+00:00", "Z"),
        "expires_at": (issued + timedelta(hours=24)).isoformat().replace("+00:00", "Z"),
        "images": images,
    }
    Path(args.output).write_bytes(json.dumps(manifest, sort_keys=True, separators=(",", ":")).encode("utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
