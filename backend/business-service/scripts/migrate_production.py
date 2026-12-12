"""Guarded production migration entry point; never deletes existing data.

Empty databases use the frozen schema baseline, without historical demo seeds.
Existing databases must be at the reviewed pre-auth baseline or a new revision.
Older revisions require an explicit, separate historical-migration review.
"""
import asyncio
import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.config.settings import get_settings

SERVICE = Path(__file__).resolve().parents[1]
SUPPORTED = {
    "20261130_zone_local_bin_codes",
    "20261211_python_auth",
    "20261211_schema_alignment",
    "20261212_dispatch_integrity",
}


async def inspect_database():
    engine = create_async_engine(get_settings().database_url)
    try:
        async with engine.begin() as connection:
            names = set(await connection.run_sync(lambda conn: inspect(conn).get_table_names()))
            if not names:
                snapshot = json.loads((SERVICE / "alembic/schema_20261211.json").read_text(encoding="utf-8"))
                for table in snapshot:
                    await connection.execute(text(table["create"]))
                for table in snapshot:
                    for index in table["indexes"]:
                        await connection.execute(text(index))
                for table in snapshot:
                    for constraint in table["foreign_keys"]:
                        await connection.execute(text(constraint["sql"]))
                await connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(128) PRIMARY KEY)"))
                await connection.execute(text("INSERT INTO alembic_version VALUES ('20261211_schema_alignment')"))
                return "initialized"
            if "alembic_version" not in names:
                raise RuntimeError("Unversioned existing database: restore a clone and reconcile before deployment")
            revisions = set((await connection.execute(text("SELECT version_num FROM alembic_version"))).scalars())
            if len(revisions) != 1 or not revisions.issubset(SUPPORTED):
                raise RuntimeError("Existing database requires historical migration review; no changes were applied")
            return "upgrade"
    finally:
        await engine.dispose()


if __name__ == "__main__":
    state = asyncio.run(inspect_database())
    if state == "upgrade":
        command.upgrade(Config(str(SERVICE / "alembic.ini")), "head")
    print("Production schema is current. No sample accounts or business records were inserted.")
