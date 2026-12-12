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
from app.database.migration_versions import is_supported_migration_source

SERVICE = Path(__file__).resolve().parents[1]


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
            if not is_supported_migration_source(revisions):
                raise RuntimeError("Existing database requires historical migration review; no changes were applied")
            return "upgrade"
    finally:
        await engine.dispose()


if __name__ == "__main__":
    state = asyncio.run(inspect_database())
    if state in {"initialized", "upgrade"}:
        command.upgrade(Config(str(SERVICE / "alembic.ini")), "head")
    from scripts.check_schema import main as check_schema
    asyncio.run(check_schema())
    print("Production migrations and schema verification passed; no sample business records were inserted.")
