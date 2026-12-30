"""Shared Alembic revision policy for migration and readiness checks."""

from collections.abc import Iterable

CURRENT_SCHEMA_REVISION = "20261230_startup_schema"

# These are the reviewed starting points the production migration command may
# upgrade. Readiness intentionally accepts only CURRENT_SCHEMA_REVISION.
SUPPORTED_PRODUCTION_REVISIONS = frozenset({
    "20261130_zone_local_bin_codes",
    "20261211_python_auth",
    "20261211_schema_alignment",
    "20261212_dispatch_integrity",
    "20261213_dispatch_integrity_repair",
    "20261223_staff_supplier_link",
    CURRENT_SCHEMA_REVISION,
})


def is_current_schema(revisions: Iterable[str]) -> bool:
    return tuple(revisions) == (CURRENT_SCHEMA_REVISION,)


def is_supported_migration_source(revisions: Iterable[str]) -> bool:
    values = tuple(revisions)
    return len(values) == 1 and values[0] in SUPPORTED_PRODUCTION_REVISIONS
