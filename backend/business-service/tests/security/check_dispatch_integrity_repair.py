"""Prove a stale stamped head can be repaired without changing dispatch rows."""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid
from urllib.parse import urlsplit

from sqlalchemy import inspect, text

from app.database.session import engine

SERVICE = Path(__file__).resolve().parents[2]
SNAPSHOT = SERVICE / "alembic" / "schema_20261211.json"


async def prepare_stale_dispatch_schema():
    url = os.environ.get("TEST_DATABASE_URL", "")
    if url != os.environ.get("DATABASE_URL") or not urlsplit(url).path.startswith("/warehub_test_"):
        raise RuntimeError("Disposable test database required")
    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    async with engine.begin() as connection:
        if await connection.run_sync(lambda conn: inspect(conn).get_table_names()):
            raise RuntimeError("Refusing to prepare a nonempty test database")
        for table in snapshot:
            await connection.execute(text(table["create"]))
        for table in snapshot:
            for index in table["indexes"]:
                await connection.execute(text(index))
        for table in snapshot:
            for foreign_key in table["foreign_keys"]:
                await connection.execute(text(foreign_key["sql"]))
        await connection.execute(text(
            "CREATE TABLE alembic_version (version_num VARCHAR(128) NOT NULL PRIMARY KEY)"))
        await connection.execute(text(
            "INSERT INTO alembic_version (version_num) VALUES ('20261212_dispatch_integrity')"))
        dispatch_id = uuid.uuid4()
        await connection.execute(text("""
            INSERT INTO dispatch_order
                (id, dispatch_number, order_number, customer_name, warehouse_id, status, priority,
                 current_location, distance_travelled_km, remaining_distance_km, eta_minutes)
            VALUES
                (:id, 'REPAIR-TEST', 'REPAIR-ORDER', 'Preservation test', 'PILOT', 'DRAFT', 'NORMAL',
                 'Unverified legacy location', 2.5, 8.0, 45.0)
        """), {"id": dispatch_id})
        before = (await connection.execute(text("""
            SELECT id, dispatch_number, order_number, customer_name, warehouse_id, status,
                   current_location, distance_travelled_km, remaining_distance_km, eta_minutes
            FROM dispatch_order WHERE id = :id
        """), {"id": dispatch_id})).one()
    return dispatch_id, before


async def verify_repaired_schema(dispatch_id, before):
    async with engine.connect() as connection:
        columns = await connection.run_sync(lambda conn: {
            column["name"] for column in inspect(conn).get_columns("dispatch_order")
        })
        tables = await connection.run_sync(lambda conn: set(inspect(conn).get_table_names()))
        required_columns = {"finished_goods_request_id", "gate_exit_details", "telemetry_recorded_at"}
        if not required_columns.issubset(columns):
            raise AssertionError(f"Missing repaired dispatch columns: {required_columns - columns}")
        required_tables = {"dispatch_stock_allocation", "dispatch_gate_exception"}
        if not required_tables.issubset(tables):
            raise AssertionError(f"Missing repaired dispatch tables: {required_tables - tables}")
        after = (await connection.execute(text("""
            SELECT id, dispatch_number, order_number, customer_name, warehouse_id, status,
                   current_location, distance_travelled_km, remaining_distance_km, eta_minutes
            FROM dispatch_order WHERE id = :id
        """), {"id": dispatch_id})).one()
        revision = (await connection.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
    assert tuple(before) == tuple(after), "Existing dispatch row changed during additive repair"
    from app.database.migration_versions import CURRENT_SCHEMA_REVISION
    assert revision == CURRENT_SCHEMA_REVISION, revision


if __name__ == "__main__":
    dispatch_id, before = asyncio.run(prepare_stale_dispatch_schema())
    subprocess.run([sys.executable, "-m", "scripts.migrate_production"], cwd=SERVICE, check=True)
    asyncio.run(verify_repaired_schema(dispatch_id, before))
    print("Stale-head dispatch repair preserved existing dispatch row data.")
