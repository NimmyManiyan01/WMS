import base64
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from deploy.cd import deploy
from deploy.cd.release_agent import ReleaseAgent


MODULE_PATH = Path(__file__).with_name("deploy.py")


class FakeRunner:
    def __init__(self, failure):
        self.failure = failure
        self.commands = []

    def __call__(self, command, *, env=None, timeout=120):
        self.commands.append(command)
        if "config" in command:
            env_file = Path(command[command.index("--env-file") + 1])
            if command.count("--env-file") > 1:
                env_file = Path(command[command.index("--env-file") + 3])
            values = deploy.parse_env(env_file)
            return json.dumps({
                "services": {
                    "business-service": {"image": values["API_IMAGE"]},
                    "frontend": {"image": values["WEB_IMAGE"]},
                    "kafka": {"image": values["KAFKA_IMAGE"]},
                },
                "volumes": {
                    "business-db-data": {"name": "db-existing"},
                    "media-uploads": {"name": "media-existing"},
                    "kafka-data": {"name": "warehub360_kafka-data"},
                    "acme-webroot": {"name": "warehub360_acme-webroot"},
                },
            })
        if command[:3] == ["docker", "volume", "inspect"]:
            return "[]"
        if "pull" in command and self.failure == "image":
            raise deploy.DeployError("injected missing image digest")
        if command and command[0] == "openssl" and self.failure == "signature":
            raise deploy.DeployError("injected invalid signature")
        if "run" in command and "migrate" in command and self.failure == "migration":
            raise deploy.DeployError("injected migration failure")
        if "up" in command and "business-service" in command and "--no-build" in command:
            is_candidate = any(".candidate-" in part for part in command)
            if is_candidate and self.failure == "update":
                raise deploy.DeployError("injected partial update failure")
        if "ps" in command:
            healthy = self.failure != "health" or not any(".candidate-" in part for part in command)
            return "\n".join(json.dumps({"Service": name, "State": "running", "Health": "healthy" if healthy else "unhealthy"}) for name in deploy.REQUIRED_SERVICES)
        return "ok"


class DeploymentFailureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.host = root / "config"
        self.state = root / "cd-state"
        self.state.mkdir()
        (self.host / "deploy" / "secrets").mkdir(parents=True)
        self.tls = root / "tls"
        (self.tls / "live" / "warehub.test").mkdir(parents=True)
        (self.tls / "live" / "warehub.test" / "fullchain.pem").write_text("cert", encoding="utf-8")
        (self.tls / "live" / "warehub.test" / "privkey.pem").write_text("key", encoding="utf-8")
        self.compose = root / "compose.yml"
        self.nginx = root / "default.conf.template"
        self.env_file = self.host / ".env.production"
        self.compose.write_text("services: {}\n", encoding="utf-8")
        self.nginx.write_text("server {}\n", encoding="utf-8")
        (self.host / "deploy" / "secrets" / "postgres_password").write_text("x", encoding="utf-8")
        (self.host / "deploy" / "secrets" / "database_url").write_text("x", encoding="utf-8")
        (self.host / "deploy" / "secrets" / "email_host_password").write_text("x", encoding="utf-8")
        (self.host / "deploy" / "secrets" / "gemini_api_key").write_text("x", encoding="utf-8")
        (self.host / "cd-attestation.pub").write_text("public key", encoding="utf-8")
        self.env_file.write_text(
            f"HOST_CONFIG_DIR={self.host}\nBUSINESS_DB_VOLUME=db-existing\nMEDIA_VOLUME=media-existing\nKAFKA_DATA_VOLUME=warehub360_kafka-data\nACME_WEBROOT_VOLUME=warehub360_acme-webroot\nTLS_CERT_DIR={self.tls}\nPUBLIC_HOST=warehub.test\n",
            encoding="utf-8",
        )
        self.old = {
            "API_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-api@sha256:" + "1" * 64,
            "WEB_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-web@sha256:" + "2" * 64,
            "KAFKA_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-kafka@sha256:" + "3" * 64,
        }
        self.new = {
            "API_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-api@sha256:" + "4" * 64,
            "WEB_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-web@sha256:" + "5" * 64,
            "KAFKA_IMAGE": "ghcr.io/nimmymaniyan01/warehub360-kafka@sha256:" + "6" * 64,
        }
        template_path = self.state / "release-templates" / "previous" / "default.conf.template"
        template_path.parent.mkdir(parents=True)
        template_path.write_text("server {}\n", encoding="utf-8")
        (self.state / "release.env").write_text(deploy.Deployer.release_values(self.old, str(template_path)), encoding="utf-8")
        volumes = {"business-db-data": "db-existing", "media-uploads": "media-existing", "kafka-data": "warehub360_kafka-data", "acme-webroot": "warehub360_acme-webroot"}
        (self.state / "last-good.json").write_text(json.dumps({**self.old, "volumes": volumes, "nginx_template": str(template_path)}), encoding="utf-8")
        (self.state / "readiness.json").write_text(json.dumps({
            "release_sha": "a" * 40,
            "backup_verified": True,
            "backup_uri": "s3://verified-bucket/backup.dump",
            "backup_sha256": "b" * 64,
            "migration_rehearsed": True,
            "reviewed_at": datetime.now(timezone.utc).isoformat(),
            "backup_created_at": datetime.now(timezone.utc).isoformat(),
            "migration_rehearsed_at": datetime.now(timezone.utc).isoformat(),
            "migration_evidence_uri": "https://audit.example.invalid/migration",
            "migration_evidence_sha256": "c" * 64,
            "signature": base64.b64encode(b"test signature").decode("ascii"),
        }), encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def make_deployer(self, failure):
        args = type("Args", (), {
            "release_sha": "a" * 40,
            "api_image": self.new["API_IMAGE"],
            "web_image": self.new["WEB_IMAGE"],
            "kafka_image": self.new["KAFKA_IMAGE"],
            "host_config_dir": str(self.host),
            "env_file": str(self.env_file),
            "compose_file": str(self.compose),
            "nginx_template": str(self.nginx),
            "state_dir": str(self.state),
            "readiness_file": str(self.state / "readiness.json"),
            "dry_run": False,
            "simulate_failure": None,
        })()
        runner = FakeRunner(failure)
        return deploy.Deployer(args, runner=runner, sleeper=lambda _: None), runner

    def test_migration_failure_keeps_old_release_without_app_update(self):
        instance, runner = self.make_deployer("migration")
        with self.assertRaisesRegex(deploy.DeployError, "injected migration failure"):
            instance.execute()
        self.assertEqual((self.state / "release.env").read_text(encoding="utf-8"), deploy.Deployer.release_values(self.old, str(self.state / "release-templates" / "previous" / "default.conf.template")))
        self.assertFalse(any("up" in command for command in runner.commands))

    def test_partial_update_failure_restores_old_images_without_database_restore(self):
        instance, runner = self.make_deployer("update")
        with self.assertRaisesRegex(deploy.DeployError, "database was not restored or downgraded"):
            instance.execute()
        self.assertEqual((self.state / "release.env").read_text(encoding="utf-8"), deploy.Deployer.release_values(self.old, str(self.state / "release-templates" / "previous" / "default.conf.template")))
        self.assertTrue(any("up" in command and ".candidate-" not in " ".join(command) for command in runner.commands))
        self.assertFalse(any("restore" in command or "down" in command for command in runner.commands))

    def test_health_failure_restores_old_images_without_database_restore(self):
        instance, runner = self.make_deployer("health")
        with self.assertRaisesRegex(deploy.DeployError, "database was not restored or downgraded"):
            instance.execute()
        self.assertEqual((self.state / "release.env").read_text(encoding="utf-8"), deploy.Deployer.release_values(self.old, str(self.state / "release-templates" / "previous" / "default.conf.template")))
        self.assertTrue(any("up" in command and ".candidate-" not in " ".join(command) for command in runner.commands))
        self.assertFalse(any("restore" in command or "down" in command for command in runner.commands))

    def test_dry_run_never_pulls_migrates_or_updates_services(self):
        instance, runner = self.make_deployer(None)
        instance.args.dry_run = True
        old_manifest = (self.state / "release.env").read_text(encoding="utf-8")
        instance.execute()
        joined = [" ".join(command) for command in runner.commands]
        self.assertFalse(any(" pull " in f" {command} " or " migrate" in command or " up " in f" {command} " for command in joined))
        self.assertEqual((self.state / "release.env").read_text(encoding="utf-8"), old_manifest)

    def test_missing_or_stale_backup_fails_before_compose(self):
        instance, runner = self.make_deployer(None)
        readiness_path = self.state / "readiness.json"
        readiness = json.loads(readiness_path.read_text(encoding="utf-8"))
        readiness["backup_uri"] = ""
        readiness_path.write_text(json.dumps(readiness), encoding="utf-8")
        with self.assertRaisesRegex(deploy.DeployError, "readiness attestation"):
            instance.execute()
        self.assertEqual(runner.commands, [])

    def test_stale_backup_fails_before_compose(self):
        instance, runner = self.make_deployer(None)
        readiness_path = self.state / "readiness.json"
        readiness = json.loads(readiness_path.read_text(encoding="utf-8"))
        readiness["backup_created_at"] = "2020-01-01T00:00:00+00:00"
        readiness_path.write_text(json.dumps(readiness), encoding="utf-8")
        with self.assertRaisesRegex(deploy.DeployError, "under 24 hours old"):
            instance.execute()
        self.assertEqual(runner.commands, [])

    def test_missing_image_fails_before_compose(self):
        instance, runner = self.make_deployer(None)
        instance.images["API_IMAGE"] = "ghcr.io/nimmymaniyan01/warehub360-api:latest"
        with self.assertRaisesRegex(deploy.DeployError, "pinned by sha256 digest"):
            instance.execute()
        self.assertEqual(runner.commands, [])

    def test_missing_registry_image_fails_before_migration_or_update(self):
        instance, runner = self.make_deployer("image")
        with self.assertRaisesRegex(deploy.DeployError, "injected missing image digest"):
            instance.execute()
        self.assertFalse(any("migrate" in command or " up " in " ".join(command) for command in runner.commands))
        self.assertEqual((self.state / "release.env").read_text(encoding="utf-8"), deploy.Deployer.release_values(self.old, str(self.state / "release-templates" / "previous" / "default.conf.template")))

    def test_invalid_attestation_signature_fails_before_compose(self):
        instance, runner = self.make_deployer("signature")
        with self.assertRaisesRegex(deploy.DeployError, "signed backup and migration attestation verification failed"):
            instance.execute()
        self.assertEqual(runner.commands[0][0], "openssl")
        self.assertFalse(any("compose" in command for command in runner.commands))


class DeploymentPersistenceTests(unittest.TestCase):
    def test_all_persistent_compose_volumes_are_external(self):
        compose = Path(__file__).parents[2] / "compose.production.yml"
        text = compose.resolve().read_text(encoding="utf-8")
        for volume in ("business-db-data", "media-uploads", "kafka-data", "acme-webroot"):
            self.assertRegex(text, rf"(?ms)^  {volume}:\s+external: true")

    def test_deployer_contains_no_volume_delete_or_database_restore_commands(self):
        source = MODULE_PATH.read_text(encoding="utf-8").lower()
        for forbidden in ("volume rm", "volume prune", "down -v", "pg_restore", "docker volume rm"):
            self.assertNotIn(forbidden, source)


class ReleaseAgentAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.state = self.root / "replay-state.json"
        self.now = datetime.now(timezone.utc)
        self.deployments = []
        self.manifest = {
            "schema": "warehub360.release.v1",
            "repository": "nimmymaniyan01/wms",
            "release_sha": "d" * 40,
            "run_id": 4815,
            "run_attempt": 1,
            "issued_at": self.now.isoformat().replace("+00:00", "Z"),
            "expires_at": (self.now + timedelta(hours=24)).isoformat().replace("+00:00", "Z"),
            "images": {
                "api": "ghcr.io/nimmymaniyan01/warehub360-api@sha256:" + "1" * 64,
                "web": "ghcr.io/nimmymaniyan01/warehub360-web@sha256:" + "2" * 64,
                "kafka": "ghcr.io/nimmymaniyan01/warehub360-kafka@sha256:" + "3" * 64,
            },
        }
        self.payload = json.dumps(self.manifest, sort_keys=True, separators=(",", ":")).encode("utf-8")
        self.signature = b"valid test signature"
        self.release = {
            "tag_name": "warehub360-approved-4815-1",
            "draft": False,
            "prerelease": False,
            "assets": [
                {"name": "release-manifest.json", "size": len(self.payload), "test_data": self.payload},
                {"name": "release-manifest.sig", "size": len(self.signature), "test_data": self.signature},
            ],
        }

    def tearDown(self):
        self.temp.cleanup()

    def make_agent(self, *, valid_signature=True, release=None):
        return ReleaseAgent(
            repository="NimmyManiyan01/WMS",
            public_key=self.root / "release-manifest.pub",
            state_file=self.state,
            fetch_releases=lambda: [release or self.release],
            fetch_asset=lambda asset: asset["test_data"],
            deployment_config={},
            signature_verifier=lambda _payload, _signature: valid_signature,
            verify_commit=lambda _sha: True,
            clock=lambda: self.now,
            preflight=lambda _manifest: None,
            deploy=lambda manifest: self.deployments.append(manifest["run_id"]),
        )

    def test_unapproved_release_without_signature_is_rejected(self):
        release = dict(self.release)
        release["assets"] = [self.release["assets"][0]]
        with self.assertRaisesRegex(deploy.DeployError, "exactly one release-manifest.sig"):
            self.make_agent(release=release).poll_once()
        self.assertEqual(self.deployments, [])
        self.assertFalse(self.state.exists())

    def test_invalid_manifest_signature_is_rejected_before_deployment(self):
        with self.assertRaisesRegex(deploy.DeployError, "signature is invalid"):
            self.make_agent(valid_signature=False).poll_once()
        self.assertEqual(self.deployments, [])
        self.assertFalse(self.state.exists())

    def test_ed25519_signature_verification_accepts_only_original_manifest(self):
        openssl = shutil.which("openssl")
        if not openssl:
            candidate = Path(r"C:\Program Files\Git\usr\bin\openssl.exe")
            if not candidate.is_file():
                self.skipTest("OpenSSL is required for the cryptographic integration check")
            openssl = str(candidate)
        private_key = self.root / "ephemeral-test-key.pem"
        public_key = self.root / "ephemeral-test-key.pub"
        manifest_path = self.root / "manifest.json"
        signature_path = self.root / "ephemeral-test-signature.bin"
        manifest_path.write_bytes(self.payload)
        subprocess.run([openssl, "genpkey", "-algorithm", "ED25519", "-out", str(private_key)], check=True, capture_output=True)
        subprocess.run([openssl, "pkey", "-in", str(private_key), "-pubout", "-out", str(public_key)], check=True, capture_output=True)
        subprocess.run([openssl, "pkeyutl", "-sign", "-inkey", str(private_key), "-rawin", "-in", str(manifest_path), "-out", str(signature_path)], check=True, capture_output=True)
        agent = self.make_agent()
        agent.public_key = public_key
        signed_bytes = signature_path.read_bytes()
        path_value = str(Path(openssl).parent) + os.pathsep + os.environ.get("PATH", "")
        with patch.dict(os.environ, {"PATH": path_value}):
            self.assertTrue(agent.verify_openssl(self.payload, signed_bytes))
            self.assertFalse(agent.verify_openssl(self.payload + b"tamper", signed_bytes))

    def test_replayed_approved_release_is_ignored(self):
        agent = self.make_agent()
        self.assertTrue(agent.poll_once())
        self.assertEqual(json.loads(self.state.read_text(encoding="utf-8"))["last_consumed_run_id"], 4815)
        self.assertFalse(agent.poll_once())
        self.assertEqual(self.deployments, [4815])

    def test_preflight_rejection_does_not_consume_or_deploy_release(self):
        agent = self.make_agent()
        agent.preflight = lambda _manifest: (_ for _ in ()).throw(deploy.DeployError("backup readiness failed"))
        with self.assertRaisesRegex(deploy.DeployError, "backup readiness failed"):
            agent.poll_once()
        self.assertFalse(self.state.exists())
        self.assertEqual(self.deployments, [])

    def test_commit_not_on_main_is_rejected(self):
        agent = self.make_agent()
        agent.verify_commit = lambda _sha: False
        with self.assertRaisesRegex(deploy.DeployError, "no longer an ancestor of main"):
            agent.poll_once()
        self.assertFalse(self.state.exists())
        self.assertEqual(self.deployments, [])


if __name__ == "__main__":
    unittest.main()
