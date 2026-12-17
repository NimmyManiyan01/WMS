"""Run tests in a disposable, loopback-only PostgreSQL cluster, never the app DB.

Windows: python scripts/test_isolated.py --postgres-bin "C:/Program Files/PostgreSQL/18/bin"
Linux:   python scripts/test_isolated.py --postgres-bin /usr/lib/postgresql/16/bin
"""
import argparse
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--postgres-bin", required=True)
    parser.add_argument("--migration-only", action="store_true")
    parser.add_argument("--production-baseline", action="store_true")
    parser.add_argument("--upgrade-preservation", action="store_true")
    parser.add_argument("--repair-dispatch", action="store_true")
    args, pytest_args = parser.parse_known_args()
    service = Path(__file__).resolve().parents[1]
    pg = Path(args.postgres_bin)
    def binary(name):
        return str(pg / (name + (".exe" if os.name == "nt" else "")))
    def run(command, **kwargs):
        return subprocess.run(command, cwd=service, check=True,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0, **kwargs)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="warehub_test_") as directory:
        data = Path(directory) / "data"
        log = Path(directory) / "postgres.log"
        run([binary("initdb"), "-D", str(data), "-U", "warehub_test", "--auth=trust", "--encoding=UTF8", "--no-locale"], stdout=subprocess.DEVNULL)
        if os.name != "nt":
            # Distribution defaults may use /var/run/postgresql, which CI users
            # cannot write. Keep sockets and lock files private and disposable.
            sockets = Path(directory) / "sockets"
            sockets.mkdir(mode=0o700)
            sockets.chmod(0o700)
            socket_path = str(sockets).replace("'", "''")
            with (data / "postgresql.conf").open("a", encoding="utf-8") as config:
                config.write(f"\nunix_socket_directories = '{socket_path}'\n"
                             "unix_socket_permissions = 0700\n")
        started = False
        try:
            # This newly initialized cluster is discarded after the run.
            # Disabling fsync avoids durable writes for every fixture TRUNCATE;
            # it never changes settings on an existing/application cluster.
            try:
                run([binary("pg_ctl"), "-D", str(data), "-l", str(log),
                     "-o", f"-F -p {port} -h 127.0.0.1", "-w", "start"], stdout=subprocess.DEVNULL)
            except subprocess.CalledProcessError:
                print("PostgreSQL startup failed. postgres.log:", file=sys.stderr, flush=True)
                print(log.read_text(encoding="utf-8", errors="replace") if log.exists()
                      else "No PostgreSQL log was created.", file=sys.stderr, flush=True)
                raise
            started = True
            db = "warehub_test_" + secrets.token_hex(8)
            run([binary("createdb"), "-h", "127.0.0.1", "-p", str(port), "-U", "warehub_test", db])
            env = dict(os.environ, TEST_DATABASE_URL=f"postgresql+asyncpg://warehub_test@127.0.0.1:{port}/{db}",
                ENVIRONMENT="test", KAFKA_ENABLED="false", CORS_ALLOW_ORIGINS='["http://test"]',
                PUBLIC_APP_URL="http://test", AUTH_COOKIE_SECURE="false", DATABASE_AUTO_CREATE_SCHEMA="false",
                DATABASE_LEGACY_SCHEMA_REPAIR="false", PYTHONDONTWRITEBYTECODE="1",
                EMAIL_HOST_USER="", EMAIL_HOST_PASSWORD="", EMAIL_HOST="", GEMINI_API_KEY="")
            env["DATABASE_URL"] = env["TEST_DATABASE_URL"]
            print("Testing against a new disposable loopback PostgreSQL cluster.", flush=True)
            command = ([sys.executable, "-m", "tests.security.check_dispatch_integrity_repair"] if args.repair_dispatch else
                [sys.executable, "-m", "tests.security.check_migration_preservation"] if args.upgrade_preservation else
                [sys.executable, "-m", "scripts.migrate_production"] if args.production_baseline else
                [sys.executable, "-m", "alembic", "upgrade", "head"] if args.migration_only else
                [sys.executable, "-m", "pytest", *(pytest_args or ["tests", "-q"])])
            result = subprocess.run(command, cwd=service, env=env)
            if result.returncode == 0 and (args.migration_only or args.production_baseline or args.upgrade_preservation or args.repair_dispatch):
                result = subprocess.run([sys.executable, "-m", "scripts.check_schema"], cwd=service, env=env)
            return result.returncode
        finally:
            if started:
                run([binary("pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"], stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    raise SystemExit(main())
