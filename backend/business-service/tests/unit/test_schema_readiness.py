"""Production readiness must agree with the reviewed Alembic revision policy."""

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import main
from app.database.migration_versions import (
    CURRENT_SCHEMA_REVISION,
    is_current_schema,
    is_supported_migration_source,
)


class _ScalarResult:
    def __init__(self, values):
        self._values = values

    def scalars(self):
        return self

    def all(self):
        return self._values


class _Connection:
    def __init__(self, revisions):
        self.revisions = revisions

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def execute(self, statement):
        if "alembic_version" in str(statement):
            return _ScalarResult(self.revisions)
        return _ScalarResult([])


class _Engine:
    def __init__(self, revisions):
        self.revisions = revisions

    def connect(self):
        return _Connection(self.revisions)


@pytest.mark.parametrize("revision", [
    "20261130_zone_local_bin_codes",
    "20261211_python_auth",
    "20261211_schema_alignment",
    "20261212_dispatch_integrity",
    CURRENT_SCHEMA_REVISION,
])
def test_migration_runner_accepts_only_reviewed_single_revision_sources(revision):
    assert is_supported_migration_source([revision])


@pytest.mark.parametrize("revisions", [
    [],
    ["unreviewed_revision"],
    [CURRENT_SCHEMA_REVISION, "unreviewed_revision"],
])
def test_migration_runner_rejects_unsupported_or_multiple_revisions(revisions):
    assert not is_supported_migration_source(revisions)


async def test_readiness_succeeds_for_current_schema(monkeypatch):
    monkeypatch.setattr(main, "engine", _Engine([CURRENT_SCHEMA_REVISION]))
    settings = SimpleNamespace(environment="production", kafka_enabled=False)

    assert await main.check_readiness(settings) == {"status": "READY"}


@pytest.mark.parametrize("revision", [
    "20261211_schema_alignment",
    "20261212_dispatch_integrity",
    "unreviewed_revision",
])
async def test_readiness_rejects_outdated_or_unsupported_schema(monkeypatch, revision):
    monkeypatch.setattr(main, "engine", _Engine([revision]))
    settings = SimpleNamespace(environment="production", kafka_enabled=False)

    with pytest.raises(HTTPException) as error:
        await main.check_readiness(settings)
    assert error.value.status_code == 503
