# WareHub360 on AWS Lightsail

This is a reviewable deployment configuration, not an instruction to deploy an
unreviewed checkout. Read `PRODUCTION_CHANGES.md` and the test results before
cutover. No AWS resources, live database changes, or Git pushes were performed
while preparing this change.

## Continuous deployment foundation

The GitHub Actions setup has two independent gates:

1. `.github/workflows/publish-images.yml` starts only after `WareHub360 CI`
   completes successfully for a push to `main`, checks that the run is from this
   repository's main branch, and builds the exact tested commit. It publishes
   `ghcr.io/nimmymaniyan01/warehub360-api`, `warehub360-web`, and
   `warehub360-kafka` under `sha-<full-commit>` tags. The publishing workflow
   treats these as write-once and fails closed if it cannot determine whether
   a tag already exists. GHCR does not enforce tag immutability at the registry
   level; deployments use immutable `@sha256:` references after resolving the
   successful commit tag, never a floating tag. Restrict package write access
   to the publishing workflow.
2. `.github/workflows/deploy-production.yml` is started manually from `main`
   with a full commit SHA. A hosted verification job requires successful push
   CI and image publishing for that exact SHA, confirms it is an ancestor of
   `main`, and resolves all three image digests. The production job then waits
   at the GitHub `production` environment and runs only on a dedicated
   self-hosted Linux x64 runner on the Lightsail instance. The runner initiates
   outbound HTTPS polling to GitHub; do not open inbound SSH for Actions.

The repository is public, so GitHub documents required-reviewer protection
for public repositories across current plans. The actual `production`
environment and required reviewer are repository settings and cannot be
created by this workflow file. An administrator must create the environment,
require at least one reviewer, prevent self-review, restrict deployment to
`main`, and verify the approval screen before enabling the runner. Before the
self-hosted job is even eligible, a hosted check uses the job's read-only
`GITHUB_TOKEN` to confirm the environment has a required-reviewers rule.
Missing environment data, an API error, or a missing reviewer rule fails that
check. The GHCR
packages do not exist until the first successful publish. After creation,
review each package's visibility and Actions access: grant this repository's
publish workflow write access and its deployment workflow read access. The
deployment job uses its short-lived `GITHUB_TOKEN`; no long-lived registry
credential is stored on the instance. Public package visibility is optional.
If the administrator cannot configure and verify required reviewers on the
`production` environment, keep the runner offline and do not run this workflow.
The secure fallback is the existing manually operated release process with a
documented independent human approval before an authorized operator acts from
the host's approved management channel; do not remove or weaken the approval
gate to make automation proceed.

### Host runner setup

Use a dedicated runner account and runner group restricted to this repository.
Register one runner with labels `self-hosted`, `linux`, `x64`, and
`warehub-production`. Install it as a service configured to start on boot and
poll GitHub over outbound HTTPS. Do not run untrusted pull request workflows on
this runner. The deployment job is the only job assigned to its label. Docker
socket access grants root-equivalent host control, so keep repository write
access and branch protection tightly limited and do not use the runner for
general CI. Keep inbound firewall rules limited to the application ports and
administrator-approved management paths; Actions requires no inbound SSH.

Prepare `/opt/warehub360` on the host with owner/group permissions for the
runner where needed and administrator-only read access for secrets. Preserve
existing data and configuration in place. Required paths:

```text
/opt/warehub360/config/.env.production
/opt/warehub360/config/cd-attestation.pub
/opt/warehub360/config/deploy/secrets/{postgres_password,database_url,email_host_password,gemini_api_key}
/opt/warehub360/config/<existing Let's Encrypt directory>
/opt/warehub360/cd-state/release.env
/opt/warehub360/cd-state/last-good.json
/opt/warehub360/cd-state/release-templates/<commit-sha>/default.conf.template
/opt/warehub360/cd-state/readiness.json   # refreshed per approved release
```

Set `HOST_CONFIG_DIR=/opt/warehub360/config` in the existing production env
file. Keep the same `COMPOSE_PROJECT_NAME` and exact `BUSINESS_DB_VOLUME`,
`MEDIA_VOLUME`, `KAFKA_DATA_VOLUME`, and `ACME_WEBROOT_VOLUME` names, TLS
directory, and secret files. All four named volumes are declared external, so
Compose refuses to create a replacement if an expected volume is missing.
The workflow stores the reviewed Nginx template per release and points the
Compose bind mount at that versioned file; the previous template remains for
rollback. The workflow never prunes or removes volumes,
does not write the production env/secrets/certificates, and does not use
`down -v`. The Compose deploy file uses GHCR digest references supplied by the
workflow and explicitly checks that every declared volume already exists.

Before the first CD run, an administrator must prepare `release.env` and
`last-good.json` with the current known-good API, web, and Kafka image digests,
the active Nginx template path, and the resolved volume names. `release.env`
uses `API_IMAGE`, `WEB_IMAGE`, `KAFKA_IMAGE`, and `NGINX_TEMPLATE_FILE` keys;
`last-good.json` records those image references, `nginx_template`, and a
`volumes` object keyed by Compose volume name. Do not guess these values: inspect the running
containers and verify their image digests and mounts. This baseline is the
application-only rollback target. Confirm that the existing application can
run with the current production database schema and the reviewed migration
behavior before approving a first release.

Create an Ed25519 approval key pair outside the host; keep the private key
offline with the release approvers and install only its public key as
`config/cd-attestation.pub`. For each release, create
`/opt/warehub360/cd-state/readiness.json` only after an off-host backup has
been copied, checksum-verified, and a restore/migration rehearsal has passed.
The signed JSON payload must include `release_sha`, `backup_verified: true`,
an `s3://` or `https://` backup URI, its SHA-256, `backup_created_at`,
`migration_rehearsed: true`, an `s3://` or `https://` migration evidence URI,
its SHA-256, `migration_rehearsed_at`, and `reviewed_at`, all timestamps in
ISO UTC. Sign canonical JSON (sorted keys, compact separators, UTF-8, excluding
the `signature` field) with `openssl pkeyutl -sign -rawin`, then base64 encode
the signature into the `signature` field. The deployer verifies it against the
host public key, requires the backup and review to be under 24 hours old, and
requires the migration rehearsal to be under 7 days old. The reviewer verifies
the referenced evidence before approving the GitHub environment. The workflow dry run
is the first execution for a release. It checks host configuration, persistent
volumes, baseline, readiness, and resolved Compose images without pulling
images, running migrations, or changing containers. Optional failure simulation
is available to host-side tests only.

### Release behavior and recovery

After the protected-environment approval, the host deployer takes a nonblocking
`flock`, checks the readiness attestation and baseline volume map, pulls pinned
digests, runs the one-shot migration, updates only the database, Kafka, API,
frontend, and Nginx services, and waits for database/Kafka/API/frontend/Nginx
health plus API readiness and frontend response. Each health poll is bounded
to 15 seconds, the readiness loop stops after 30 checks, and the deployment
job has a 90-minute ceiling to leave time for bounded rollback. The existing named volumes
and host-mounted configuration remain in place.

If image pull or migration fails, the app update is not run. If service update
or health checking fails, the deployer reapplies the prior digest-pinned
application images and checks their health. It never restores a database
backup, runs a destructive downgrade, or deletes volumes. If the schema
migration already succeeded, restoring the old app can still be incompatible;
stop and assess the migration and application logs, then use a forward fix or
an explicitly reviewed manual database recovery plan. The automated rollback
does not claim data rollback.

The GitHub workflow concurrency group serializes all production runs and does
not cancel an active deployment; the host `flock` also rejects overlapping
deployments from another invocation. Workflow permissions are read-only for
contents/actions/packages on verification and read-only contents on the
deployment runner. Only image publishing receives `packages: write`.

Run the failure-path tests from the repository root with:

```sh
python3 -m unittest deploy.cd.test_deploy -v
```

The tests cover dry run, missing images, missing backup evidence, invalid
attestation signature, migration failure, partial service update, and failed
health checks. They verify that the previous image manifest remains active and
no database restore or downgrade command is issued.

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
