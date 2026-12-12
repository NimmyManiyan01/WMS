# Backend setup

The supported backend is Python FastAPI with PostgreSQL and optional local
Kafka. Production retains Kafka for outbox notifications. Java authentication,
Maven, JWKS, and unused Redis are retired.

Follow [the service README](business-service/README.md) for development and
[DEPLOYMENT.md](../DEPLOYMENT.md) for reviewed Lightsail deployment. The backend
Compose file is a compatibility include of `../compose.production.yml`.

Do not reuse old mock credentials, run wipe scripts, or delete Docker volumes.
Existing account hashes are preserved; unsalted legacy hashes require an explicit
password reset. Database migration and bootstrap commands are never run
implicitly at application startup.

For a host-run backend with notifications enabled, start the separate local
broker from `business-service`:

```powershell
docker compose -f compose.kafka.local.yml up -d
docker compose -f compose.kafka.local.yml exec kafka-local /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
```

Use `KAFKA_ENABLED=true`, `KAFKA_BOOTSTRAP_SERVERS=localhost:9092`, and
`KAFKA_SECURITY_PROTOCOL=PLAINTEXT`. The broker must advertise `localhost:9092`
to a host-run client. Production Compose instead advertises `kafka:9092` within
its private Docker network and does not publish a host broker port. Do not use
that address for a host-run backend. A missing local `KAFKA_ENABLED` defaults to
true, so an absent broker causes producer startup to fail deliberately.

For local work that does not exercise notifications, set `KAFKA_ENABLED=false`
explicitly in the process environment. This disables the outbox relay and
notification consumer; it is not a production configuration. Keep `aiokafka`
installed in both modes. The isolated test runner already disables Kafka and
uses a new disposable PostgreSQL cluster, never the configured application DB.
