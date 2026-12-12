"""
Central application configuration.

All values are overridable via environment variables (12-factor style).
See .env.example at the service root for the full list.
"""
from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=SERVICE_ROOT / ".env",
        env_file_encoding="utf-8",
        secrets_dir=Path("/run/secrets") if Path("/run/secrets").is_dir() else None,
        hide_input_in_errors=True,
        extra="ignore"
    )

    # --- Service identity -------------------------------------------------
    service_name: str = "business-service"
    environment: Literal["local", "dev", "development", "test", "staging", "prod", "production"] = "local"
    api_prefix: str = "/api"
    log_level: str = "INFO"
    log_json: bool = Field(default=False)

    # --- Database -----------------------------------------------------------
    database_url: str = Field(
        default="postgresql+asyncpg://localhost/ams_business",
        description="Async SQLAlchemy URL for the business database (one DB per deployable unit).", repr=False,
    )
    database_pool_size: int = 10
    database_max_overflow: int = 20
    database_echo: bool = False
    database_auto_create_schema: bool = Field(
        default=False,
        description="Create missing ORM tables during startup. Prefer Alembic migrations.",
    )
    database_legacy_schema_repair: bool = Field(
        default=False,
        description="Run the slow, idempotent legacy schema-repair routine during startup.",
    )

    # --- Python sessions / public origin -----------------------------------
    public_app_url: str = "http://localhost:8080"
    auth_cookie_name: str = "warehub_session"
    auth_cookie_secure: bool = True
    auth_session_seconds: int = Field(default=28800, ge=300, le=86400)
    auth_remember_seconds: int = Field(default=604800, ge=300, le=2592000)
    auth_login_limit: int = Field(default=10, ge=1, le=100)

    # --- Kafka ---------------------------------------------------------------
    kafka_bootstrap_servers: str = Field(default="localhost:9092")
    kafka_client_id: str = Field(default="business-service")
    kafka_topic_prefix: str = Field(default="ams")
    kafka_consumer_group: str = Field(default="business-service-notification")
    kafka_security_protocol: str = Field(default="PLAINTEXT")

    # --- Redis (caching, rate limiting, idempotency keys) ---------------------
    # Redis was unused and is intentionally not required.
    kafka_enabled: bool = True

    # --- Outbox relay ----------------------------------------------------------
    outbox_poll_interval_seconds: int = Field(default=2)
    outbox_batch_size: int = Field(default=100)

    # --- Gemini document extraction ------------------------------------------
    gemini_api_key: str = Field(default="", repr=False)
    gemini_model: str = Field(default="gemini-3.1-flash-lite-preview")

    # --- CORS ------------------------------------------------------------------
    cors_allow_origins: List[str] = Field(default_factory=lambda: ["http://localhost:8080", "http://127.0.0.1:8080"])

    # --- Observability -----------------------------------------------------------
    otel_exporter_otlp_endpoint: str = Field(default="http://otel-collector:4317")
    otel_enabled: bool = Field(default=False)
    prometheus_enabled: bool = Field(default=True)

    # --- Email SMTP Settings ----------------------------------------------------
    email_host: str = Field(default="smtp.gmail.com")
    email_port: int = Field(default=587)
    email_timeout_seconds: int = Field(default=8, ge=1, le=60)
    email_host_user: str = Field(default="")
    email_host_password: str = Field(default="", repr=False)
    email_from_name: str = Field(default="Warehub 360 degree Procurement")
    procurement_email: str = Field(default="")
    warehouse_email: str = Field(default="")

    @model_validator(mode="after")
    def production_configuration(self):
        if self.environment.lower() in {"prod", "production", "staging"}:
            if not self.public_app_url.startswith("https://") or not self.auth_cookie_secure:
                raise ValueError("Production requires HTTPS and secure session cookies")
            if self.database_auto_create_schema or self.database_legacy_schema_repair:
                raise ValueError("Production schema changes must use reviewed Alembic migrations")
            if any(o == "*" or not o.startswith("https://") for o in self.cors_allow_origins):
                raise ValueError("Production CORS origins must be explicit HTTPS origins")
            from sqlalchemy.engine import make_url
            url = make_url(self.database_url)
            if url.drivername != "postgresql+asyncpg" or not url.host or not url.username or len(url.password or "") < 20:
                raise ValueError("Production requires PostgreSQL credentials with a password of at least 20 characters")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

