"""Create local Compose secret files without printing values or connecting to a DB.

For an existing volume pass --existing and enter its current database password.
Run on the Lightsail host; files are never committed or copied into images.
"""
import argparse
from getpass import getpass
import os
from pathlib import Path
import secrets
from urllib.parse import quote


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--existing", action="store_true")
    parser.add_argument("--database", default="ams_business")
    parser.add_argument("--user", default="ams_business")
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent / "secrets"
    if directory.exists() and any(directory.iterdir()):
        raise SystemExit("Secrets already exist. Back them up and rotate deliberately; refusing to overwrite.")
    password = getpass("Database password (existing password required; empty generates one for a NEW database): ")
    if not password and args.existing:
        raise SystemExit("The existing database password is required")
    password = password or secrets.token_urlsafe(48)
    if len(password) < 20:
        raise SystemExit("Production database passwords require at least 20 characters; review and rotate weak existing credentials first")
    smtp = getpass("SMTP password (empty disables email): ")
    gemini = getpass("Gemini API key (optional): ")
    values = {
        "postgres_password": password,
        "database_url": f"postgresql+asyncpg://{quote(args.user, safe='')}:{quote(password, safe='')}@business-db:5432/{quote(args.database, safe='')}",
        "email_host_password": smtp, "gemini_api_key": gemini,
    }
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name != "nt":
        directory.chmod(0o700)
    for name, value in values.items():
        path = directory / name
        with path.open("x", encoding="utf-8") as output:
            output.write(value)
        # Compose bind-mounts each secret file into its authorized containers.
        # The parent directory restricts host access; container users can read
        # only those individual files explicitly granted by Compose.
        if os.name != "nt":
            path.chmod(0o444)
    print("Secret files created. Values were not printed. Keep deploy/secrets private and backed up securely.")


if __name__ == "__main__":
    main()
