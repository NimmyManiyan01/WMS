# WareHub360 on AWS Lightsail

This is a reviewable deployment configuration, not an instruction to deploy an
unreviewed checkout. Read `PRODUCTION_CHANGES.md` and the test results before
cutover. The documented CD flow does not itself access AWS or deploy the
application; host installation and activation require a separate operator step.

## Continuous deployment foundation

CI and image publishing run on GitHub-hosted runners. `.github/workflows/deploy-production.yml`
is manually dispatched from `main`; its hosted verification job requires
successful CI and image publishing for the exact full commit SHA, confirms the
commit is on `main`, and resolves API, frontend, and Kafka images to SHA-256
digests. A second GitHub-hosted job uses the protected `production` environment.
GitHub must require at least one human reviewer there and restrict deployments
to `main`, with self-review disabled. The workflow checks for both an assigned
reviewer and `prevent_self_review` before image release verification. It
publishes a signed release manifest only after environment approval. If
environment protection or its read-only API check is missing or unavailable,
release publication fails closed.

The production host has no GitHub Actions runner. A dedicated outbound-only
agent polls public GitHub Releases over HTTPS, validates the signed manifest
against a pinned Ed25519 public key, verifies repository, release SHA, unique
workflow run, time window, and all three digest-pinned image names, and checks
the local signed backup/migration readiness attestation before updating
services. Its durable run-ID watermark rejects replay; the watermark advances
before a deployment starts, so a failed attempt requires a newly approved run.
The poller needs no GitHub token, SSH, inbound deployment port, or cloud
credential. Set the three GHCR packages to public so the host can pull images
without a stored registry token; verify no secrets or private assets are
included in those images. A malformed, unsigned, unapproved, expired, or
replayed release is rejected without changing the running application.

### Host preparation (documented only; not installed by this change)

Prepare a dedicated service account with no interactive login and install its
reviewed code and pinned public key through the host's normal administrative
process. The agent needs outbound HTTPS to `api.github.com`, `github.com`, and
GHCR. It needs local Docker access to pull images and run Compose; Docker socket
access is effectively root, so isolate the host and run no untrusted code as
this account. Do not install a GitHub Actions runner.
No inbound SSH or deployment port is needed by the agent; retain only the
existing application ingress policy.

Example agent configuration (paths and repository are non-secret):

```json
{
  "repository": "NimmyManiyan01/WMS",
  "manifest_public_key": "/opt/warehub360/config/release-manifest.pub",
  "replay_state_file": "/opt/warehub360/cd-state/replay-state.json",
  "poll_seconds": 60,
  "deployment": {
    "host_config_dir": "/opt/warehub360/config",
    "env_file": "/opt/warehub360/config/.env.production",
    "compose_file": "/opt/warehub360/agent/compose.production.yml",
    "nginx_template": "/opt/warehub360/agent/default.conf.template",
    "state_dir": "/opt/warehub360/cd-state",
    "readiness_file": "/opt/warehub360/cd-state/readiness.json"
  }
}
```

After administrator review, a systemd unit can run the poller as that dedicated
account. Keep the unit and config administrator-owned; grant write access only
to the replay/deployment state directory. Docker socket access remains
root-equivalent even with systemd hardening:

```ini
[Unit]
Description=WareHub360 approved release poller
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=simple
User=warehub-deploy
ExecStart=/usr/bin/python3 /opt/warehub360/agent/release_agent.py --config /opt/warehub360/agent/agent-config.json
Restart=on-failure
RestartSec=15
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/opt/warehub360/cd-state
BindPaths=/var/run/docker.sock

[Install]
WantedBy=multi-user.target
```

Review the unit, filesystem access, and container mount permissions for the
host's Docker and systemd versions before an administrator enables it.

Keep `/opt/warehub360/config/.env.production`, existing database and media
volumes, Kafka data, ACME webroot, TLS certificate directory, and secret files
in place. The Compose volumes remain external and the TLS mount read-only. The
agent does not prune, remove, recreate, or rename volumes and never restores a
database. Preserve the known-good `release.env` and `last-good.json` rollback
baseline. Install only the release manifest public key on the host; store the
matching private key as the `PRODUCTION_MANIFEST_SIGNING_KEY` secret on the
GitHub `production` environment so it is available only to the approved hosted
job. The separate host readiness public key continues to verify the signed
off-host backup and migration rehearsal evidence.

For each release, refresh the signed readiness attestation only after an
off-host backup has been checksum-verified and migration rehearsal has passed.
The deployer requires the reviewed backup under 24 hours old and migration
rehearsal under 7 days old. It verifies the image digests and all existing
volume mappings, pulls images, runs migration, updates services, and performs
bounded service and HTTP health checks. If update or health checks fail, it
reapplies prior application image references only; it does not restore or
downgrade the database. GitHub workflow concurrency and the host deployment
lock prevent overlapping approvals and deployments.

Run local failure-path tests from the repository root with:

```sh
python3 -m unittest deploy.cd.test_deploy -v
```

Coverage includes dry run, missing images or backup evidence, invalid
attestation and manifest signatures, unapproved releases, replay, migration
failure, partial update, health-check failure, volume preservation, and
application-only rollback.

## Architecture

One Linux **x86-64** Lightsail instance runs Nginx, the React/TanStack Node SSR
frontend, one Python FastAPI worker, PostgreSQL 16, and single-node Kafka.
Start capacity planning at 8 GB RAM and measure OCR load. Nginx alone publishes
ports 80/443. API 8000, frontend 3000, PostgreSQL 5432, and Kafka 9092/9093 are
reachable only through container networks. The API has an egress network for
SMTP and Gemini. Redis was unused and is not deployed. Kafka is retained for
the transactional outbox and notifications. This single-host arrangement is
not highly available; maintain tested off-host backups.

The old Java service, Maven reactor, JWKS validator, and Java shared library
have been retired. The old authentication database volume is **not deleted or
reused**. Python accounts live in the existing business database.

## 1. Review, inventory, and backup

1. Review the working tree, including pre-existing uncommitted frontend assets.
   Build a release from the exact reviewed files. Do not force-push.
2. Inventory `docker ps`, `docker volume ls`, and the mounts of the existing
   database and API containers. Record the exact business database volume and
   PostgreSQL major version. Never attach PostgreSQL 16 to another major
   version's data directory; restore a logical backup into a compatible new
   volume instead. This repository's original Compose used PostgreSQL 16.
3. Back up the business database in custom `pg_dump -Fc` format, the retired
   auth database, uploads, and existing configuration. Restore those backups
   onto a separate rehearsal environment and verify row counts and workflows.
   Existing service names/credentials vary; use the existing database tool's
   password prompt or protected password file rather than a password argument.
4. Stop the old application before final backup/cutover. Stop its database
   container before starting the replacement against the same volume. Two
   PostgreSQL processes must never share a data directory.

**Never run `docker compose down -v`, `docker volume prune`, wipe scripts, or
the old application's development reset endpoint.** Removing a service
definition does not delete its existing named volumes. The compatibility
entry point `backend/docker-compose.yml` includes the production configuration;
prefer the explicit root commands below.

## 2. Host, DNS, and configuration

Use a maintained Linux Lightsail image, install Docker Engine and the Docker
Compose plugin from their official instructions, attach a static public IP,
and point your DNS hostname to it. Permit inbound 80/443; restrict SSH to your
administrative addresses. Do not open application, database, or Kafka ports.

From `WMS`:

```sh
cp .env.production.example .env.production
```

Fill in every blank required entry:

| Name | Meaning |
| --- | --- |
| `PUBLIC_HOST` | DNS hostname only, without a scheme or path |
| `BUSINESS_DB_VOLUME` | Exact existing volume name, or an explicitly created new volume for a fresh installation |
| `MEDIA_VOLUME` | Prepared persistent upload volume name |
| `KAFKA_DATA_VOLUME` | Exact existing persistent Kafka data volume name |
| `ACME_WEBROOT_VOLUME` | Persistent ACME challenge webroot volume name |
| `TLS_CERT_DIR` | Absolute host directory holding Let's Encrypt's `live/`, `archive/`, etc. |
| `KAFKA_CLUSTER_ID` | Stable Kafka cluster ID generated once; keep it with the Kafka data |
| `POSTGRES_DB`, `POSTGRES_USER` | Must match the existing database when reusing data |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER` | SMTP provider configuration; 587 uses STARTTLS, 465 uses TLS |
| `PROCUREMENT_EMAIL` | Internal procurement recipient if used by your workflows |
| `HOST_CONFIG_DIR` | Absolute persistent directory containing production secrets and host configuration |

Production `API_IMAGE`, `WEB_IMAGE`, and `KAFKA_IMAGE` values are provided by
the deployment workflow as digest-pinned references in `cd-state/release.env`;
do not set floating image tags in `.env.production`.

Generate a Kafka cluster ID using the broker's tool, without starting a broker:

```sh
docker run --rm --entrypoint /opt/kafka/bin/kafka-storage.sh apache/kafka:3.9.1 random-uuid
```

Store that identifier in `.env.production`; it is not a password. Preserve it
when reusing Kafka data. The previous Bitnami broker's data format/location
must be reviewed before moving any existing broker data to this Apache image.

Create secret files without displaying their values:

```sh
python3 deploy/configure_secrets.py --existing --database YOUR_DATABASE --user YOUR_DATABASE_USER
```

For a genuinely new database omit `--existing`. For an existing volume enter
its **current password**: `POSTGRES_PASSWORD_FILE` does not rotate an existing
PostgreSQL user's password. The script creates separate database-password,
database-URL, SMTP-password, and Gemini-key files and refuses to overwrite
existing files. Optional SMTP/Gemini secrets may be empty; those features then
need configuration before their acceptance tests can pass.

Production configuration requires a database password of at least 20
characters. If the existing database still uses a weak development password,
plan and review its rotation before cutover, then supply that matching password.
The preparation scripts do not change any existing database password.
Credentials previously embedded in repository history must be reviewed and
rotated before cutover. Removing their source does not rotate them. Production
images include only the reviewed administration/migration tools, excluding
legacy wipe, diagnostic, and test scripts.

`deploy/secrets` must remain private on the host (directory mode 0700). The
individual read-only files are mounted only into authorized containers and
are readable by their nonroot users. Back them up encrypted. Compose secrets
on a single VM are file mounts, not an encrypted secrets-management service.
Do not commit `.env.production`, secret files, certificates, or backups.

## 3. Preserve uploads

The upload directory is `/app/media_uploads`, owned by API UID/GID 10001.
Copy existing uploads into a new persistent volume **before** replacing the
old API container. Keep the original copy until restoration is verified.
For a fresh deployment explicitly create both external volumes:

```sh
docker volume create YOUR_BUSINESS_VOLUME
docker volume create YOUR_MEDIA_VOLUME
```

Do not create a new business volume for an existing deployment by accident.
The external-volume declarations intentionally make Compose fail when a
configured volume does not exist. Initialize ownership of a new upload volume:

```sh
docker run --rm -v YOUR_MEDIA_VOLUME:/data alpine:3.22 chown 10001:10001 /data
```

If importing uploads, copy them through a temporary mounted staging directory,
then set their ownership to 10001:10001. Verify file counts and a sample of
document checksums. Documents are served by the API after authorization;
Nginx must not expose the volume directly. Saved email HTML, text diagnostics,
scripts, SVG, and logs are not downloadable through `/media`.

## 4. Build and rehearse migrations

All following commands run from `WMS`, after review, on the intended host or a
rehearsal clone. They were not run against a live deployment during this task.

```sh
docker compose --env-file .env.production -f compose.production.yml config --quiet
docker compose --env-file .env.production -f compose.production.yml build
docker compose --env-file .env.production -f compose.production.yml up -d business-db
docker compose --env-file .env.production -f compose.production.yml run --rm migrate
docker compose --env-file .env.production -f compose.production.yml run --rm --no-deps business-service python -m scripts.check_schema
```

The production migration entry point behaves as follows:

- An empty database is initialized from the reviewed, frozen schema snapshot,
  without historical sample records, users, suppliers, docks, or passwords.
- An existing database must have exactly one reviewed revision:
  `20261130_zone_local_bin_codes`, `20261211_python_auth`, or
  `20261211_schema_alignment`. Unversioned/older/multiple-head databases are
  refused before mutation. Reconcile a restored clone and review the pending
  historical migrations separately; never stamp an existing database blindly.
- New revisions add session, attempt, and upload-ownership tables, make staff
  store assignment nullable for global administrators, and add missing legacy
  tables/columns. No existing business tables or rows are dropped or replaced.
  Newly added columns on existing tables are nullable rather than populated
  with invented business values. Validate older records that need real values.
- The frozen alignment snapshot provides column coverage, not automatic
  cleanup or tightening of historical constraints/types. Review schema
  differences and row integrity on the restored clone.

There are no automatic startup schema repairs. Run a single API worker because
its scheduler and outbox relay currently run in-process.

## 5. Accounts and credential transition

Existing staff and supplier IDs, business relationships, and password-hash
records remain intact. Unsalted SHA256 passwords, mock tokens, old role-header
identities, and old invitation links are deliberately rejected. Existing
browser authentication state must be cleared at cutover.

Treat this as an authentication cutover: prior browser sessions are not
imported into `auth_session` and will be invalid. Require affected staff and
supplier accounts with non-Argon2id password hashes to use the interactive
password-reset process below; do not try to translate legacy hashes. Clear
browser cookies/local session state before users sign in again. Reissue any
supplier RFQ/PO invitations created before cutover through the application;
old signed links cannot be used. Notify API/mobile integrators that legacy JWTs,
mock tokens, role headers, and development login are removed. They must use the
database-backed login/session flow (`/api/v1/auth/login`); mobile clients request
the bearer-session response and must store/send that returned short-lived token.
Complete this transition with pilot users and integrations in staging before
changing production traffic.

Create the first named administrator interactively, without a dummy store:

```sh
docker compose --env-file .env.production -f compose.production.yml run --rm --no-deps business-service python -m scripts.auth_admin create-admin
```

Reset existing staff/supplier passwords through a reviewed administrator
workflow or the interactive utility:

```sh
docker compose --env-file .env.production -f compose.production.yml run --rm --no-deps business-service python -m scripts.auth_admin reset-password --kind staff
docker compose --env-file .env.production -f compose.production.yml run --rm --no-deps business-service python -m scripts.auth_admin reset-password --kind supplier
```

Passwords are prompted, never command arguments. New/reset passwords require
12–128 characters and use Argon2id. A password change invalidates every session
for that credential. Disabled accounts and suppliers cannot authenticate.
Sending another RFQ never resets an existing supplier password. New suppliers
use a cryptographically random, one-use database-backed invitation, then set
their permanent password. Resend invitations through the actual business flow;
pre-cutover links cannot be trusted because the old signing secret was public.

## 6. TLS and startup

Prepare `TLS_CERT_DIR`, make sure DNS resolves to this host, and ensure port 80
is free for the first certificate issuance:

```sh
docker compose --env-file .env.production -f compose.production.yml run --rm --service-ports certbot certonly --standalone --domain YOUR_HOSTNAME --email YOUR_ADMIN_EMAIL --agree-tos --non-interactive
docker compose --env-file .env.production -f compose.production.yml up -d kafka business-service frontend nginx
docker compose --env-file .env.production -f compose.production.yml exec nginx nginx -t
```

Nginx redirects HTTP to the configured HTTPS hostname, terminates TLS 1.2/1.3,
limits authentication requests, hides operational endpoints, and forwards
`/api` and `/media` to Python. All other paths go to the Node SSR server.
Browser sessions use Secure, HttpOnly, SameSite=Strict cookies; unsafe cookie
requests also require an exact trusted Origin. Native clients receive an
expiring bearer session and must use HTTPS. They cannot authenticate offline.

Use a root-owned host timer/cron to run certificate renewal and reload Nginx
after success. Rehearse renewal first:

```sh
docker compose --env-file .env.production -f compose.production.yml run --rm certbot renew --webroot -w /var/www/certbot --dry-run
docker compose --env-file .env.production -f compose.production.yml run --rm certbot renew --webroot -w /var/www/certbot --quiet
docker compose --env-file .env.production -f compose.production.yml exec -T nginx nginx -s reload
```

Keep the ACME webroot volume and certificate directory across redeployments.

## 7. Release acceptance and operations

Before approval, verify staff/supplier login, wrong-password rejection,
first-password setup, logout, expiry, password reset, suspended users, forged
role headers, cross-supplier PO/ASN/RFQ access, cross-store access, private
documents, all warehouse workflows, SMTP delivery, Gemini/OCR, and outbox
delivery. Test container restart persistence and restore an off-host backup.
Inspect `docker compose ps`, API readiness, broker consumer health, database
capacity, disk usage, certificate expiry, and outbox lag. Readiness is internal;
it is not a substitute for testing real business operations.

Keep backups of PostgreSQL, uploads, secrets, and configuration outside this
instance. Rollback requires a reviewed image/configuration and, when schema or
business data changed, the matching verified backup. Do not downgrade the
schema-alignment migration: it intentionally refuses destructive rollback.

### Backup, restore rehearsal, and rollback

On the Lightsail host, write backups with restrictive permissions and copy
them to encrypted off-host storage. These commands do not stop the service:

```sh
umask 077
backup_dir=/var/backups/warehub
mkdir -p "$backup_dir"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
docker compose --env-file .env.production -f compose.production.yml exec -T business-db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_dir/business-$stamp.dump"
docker run --rm -v "${MEDIA_VOLUME}:/source:ro" -v "$backup_dir:/backup" alpine:3.22 sh -c "tar -C /source -czf /backup/media-$stamp.tar.gz ."
```

Encrypt and transfer the dump, uploads archive, secret backup, and the exact
release/configuration manifest off-host; verify checksums and retention. Rehearse
restoration to a separately named PostgreSQL volume and database, never into
the production volume. Use a compatible PostgreSQL major version, create the
target database, run `pg_restore --no-owner --dbname=...`, run the migration
and schema checks, and compare important row counts and workflow behavior.

For rollback, stop ingress first, preserve the failed release's logs and
database snapshot, then redeploy the previously reviewed image tags and matching
configuration. If the new release migrated or wrote business data, restore its
pre-cutover backup to a separate volume and validate it before switching the
configured external volume name. Keep the original volume intact until the
rollback and application workflows are confirmed. Never use `down -v`, prune,
or run a destructive downgrade.

### Credential rotation before cutover

- Revoke and replace any database password that appeared in source, history,
  logs, or screenshots; update the database role, secret files, and URL together.
- Rotate SMTP provider credentials and Gemini keys independently; update the
  secret files and revoke the old provider credentials. Test SMTP connection,
  STARTTLS/TLS, and authentication without calling `sendmail` or sending a
  message. Send a real message only as an explicitly approved acceptance step.
- Revoke exposed AWS access keys and replace them with a least-privilege
  deployment identity; do not place AWS credentials in Compose or the repo.
- Retire exposed legacy JWT, invitation, and mock-token signing values. The
  Python database sessions do not use those legacy values; clear browser state
  and reissue invitations through the application.
- Rotate any other credentials found by reviewing current files and repository
  history. Update one consumer at a time, verify it, then revoke the old value.

### Authenticated staging browser smoke sequence

Run only against an isolated staging database with a named test staff account
and supplier account. In a clean browser profile, verify: HTTPS certificate
and HTTP redirect; staff login and session cookie flags; refresh and direct
navigation to an authorized route; logout and protected-route redirect; a
second role's denied route; supplier login and supplier-scoped records; denied
cross-supplier record access; expired/revoked session handling; and one
read-only warehouse list/detail workflow with loading, empty, and error states.
Use browser network tools to confirm API requests go through same-origin
`/api`, cookies accompany requests, no bearer/mock token fallback is used, and
no API/database/Kafka host port is reachable. Record status, role, route, and
request outcome without recording passwords, cookies, or invitation tokens.
Do not create, dispatch, approve, or email real business records as a smoke test.

### Runtime resource and logging checks

Compose bounds each container's Docker JSON logs to five 10 MiB files. The
configuration intentionally does not impose hard CPU or memory ceilings before
measuring OCR and database workload. Start with an 8 GiB host, monitor per
container RSS, CPU, disk and PostgreSQL/Kafka volume growth, and set reviewed
limits only after staging measurements. Check `docker compose ps`, health
states, restart counts, and `docker stats`; alert on disk pressure and backup
age. The database, Kafka, API, frontend, and Nginx have persistent restart
policies; only the one-shot migration and Certbot jobs do not.

Local validation uses `backend/business-service/scripts/test_isolated.py`;
it creates a random-port disposable PostgreSQL cluster and disables external
SMTP/Gemini credentials. The regular test harness refuses application database
URLs. Docker/HTTPS runtime verification still requires a Docker-capable host.

References: [Docker Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/),
[TanStack Node hosting](https://tanstack.com/start/latest/docs/framework/react/guide/hosting),
[OWASP sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
