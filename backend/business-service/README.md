# WareHub360 Python business service

FastAPI owns authentication, authorization, and all existing warehouse modules.
Staff accounts remain in `store_manager_user`; supplier accounts remain in
`supplier_user`. New authentication state lives in additive session, login
attempt, and upload-ownership tables. Java, Maven, JWKS, and Redis are not
runtime dependencies.

Production deployment: [Lightsail deployment instructions](../../DEPLOYMENT.md).
Review the change/test report in [PRODUCTION_CHANGES.md](../../PRODUCTION_CHANGES.md).
The technical documentation describes the business modules; older authentication
sections are superseded by these deployment and security instructions.

## Local development

Use Python 3.12 or 3.13. From this service directory:

```sh
uv sync --frozen
cp .env.example .env
# Set DATABASE_URL to your own development PostgreSQL database.
# Only for a reviewed database, initialize/upgrade using:
uv run python -m scripts.migrate_production
uv run python -m scripts.auth_admin create-admin
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`KAFKA_ENABLED=false` is available for local development; it suspends outbox
publication. Production Compose enables Kafka and persists its data. Redis has
no active use and was removed. Paddle OCR is optional (`uv sync --extra paddle`)
and must be deliberately enabled with `ENABLE_PADDLE_OCR=true`.

Browser login is `POST /api/v1/auth/login` with an exact trusted Origin. It sets
an HttpOnly cookie; native clients explicitly request `client=mobile` for a
bearer session. Both are database-backed, expire, and are revoked on logout,
password changes, or account suspension. No mock login, role headers, or default
passwords are accepted. Legacy SHA256 credentials require an explicit reset.

## Safe tests

Never point tests at an application database. The harness refuses to run
without an isolated URL; this runner creates and removes its own cluster:

```sh
uv run python scripts/test_isolated.py --postgres-bin /usr/lib/postgresql/16/bin tests/security -q
uv run python scripts/test_isolated.py --postgres-bin /usr/lib/postgresql/16/bin --production-baseline
```

The Windows PostgreSQL binary directory may also be supplied. External SMTP and
Gemini credentials are disabled for these runs. Review legacy regression failures
rather than restoring the removed authentication bypasses to make them pass.
