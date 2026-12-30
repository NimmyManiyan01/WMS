"""Rehearse the upgrade and an API start on synthetic records in a disposable database.

Every table gets rows, including rows that only fit the retired warehouse
tables, so a lost or changed value anywhere fails the check.
"""
import asyncio
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from urllib.parse import urlsplit

from sqlalchemy import insert, text

from app.database.session import engine, AsyncSessionFactory
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreManagerUserModel
from app.modules.procurement.infrastructure.persistence.models import SupplierModel, SupplierUserModel, PurchaseOrderModel
from app.security.passwords import hash_password

SERVICE = Path(__file__).resolve().parents[2]
BUSINESS_TABLES = ["store", "store_manager_user", "supplier", "supplier_user", "purchase_order"]
UNITS = "finished_goods_uom_option"  # The only table where the upgrade adds rows.
# Older databases point these columns at tables the application no longer uses.
RETIRED_REFERENCES = [
    ("assembly_stock_reservation", "store_id", "fk_assembly_stock_reservation_store_id_store", "warehouse_configuration", "store"),
    ("storage_location", "zone_id", "storage_location_zone_id_fkey", "warehouse_zone", "store_zone"),
    ("storage_location", "bin_id", "storage_location_bin_id_fkey", "warehouse_bin", "store_bin"),
    ("pickup_task", "store_id", "pickup_legacy_store_fk", "warehouse_configuration", "store"),
    ("assembly_requisition", "assigned_store_id", "requisition_legacy_store_fk", "warehouse_configuration", "store"),
    ("inventory_issue_transaction", "zone_id", "issue_legacy_zone_fk", "warehouse_zone", "store_zone"),
]


async def prepare():
    url = os.environ.get("TEST_DATABASE_URL", "")
    if url != os.environ.get("DATABASE_URL") or not urlsplit(url).path.startswith("/warehub_test_"):
        raise RuntimeError("Disposable test database required")
    snapshot = json.loads((SERVICE / "alembic/schema_20261211.json").read_text(encoding="utf-8"))
    tables = [table for table in snapshot if not table["name"].startswith("auth_")]
    async with engine.begin() as conn:
        exists = await conn.scalar(text("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public'"))
        if exists:
            raise RuntimeError("Refusing to initialize a nonempty database")
        for table in tables:
            await conn.execute(text(table["create"]))
        for table in tables:
            for index in table["indexes"]:
                await conn.execute(text(index))
        for table in tables:
            for fk in table["foreign_keys"]:
                await conn.execute(text(fk["sql"]))
        await conn.execute(text("ALTER TABLE notification DROP COLUMN recipient_supplier_id"))
        await conn.execute(text("ALTER TABLE notification DROP COLUMN recipient_store_id"))
        await conn.execute(text("ALTER TABLE store_manager_user ALTER COLUMN store_id SET NOT NULL"))
        for name in sorted({target for *_, target, _ in RETIRED_REFERENCES}):
            await conn.execute(text(f"CREATE TABLE {name} (id UUID PRIMARY KEY, name VARCHAR(64))"))
        for table, column, constraint, retired, _ in RETIRED_REFERENCES:
            names = (await conn.execute(text("""
                SELECT c.conname FROM pg_constraint c
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                WHERE c.contype = 'f' AND c.conrelid = to_regclass(:t) AND a.attname = :c"""),
                {"t": table, "c": column})).scalars().all()
            for name in names:
                await conn.execute(text(f'ALTER TABLE {table} DROP CONSTRAINT "{name}"'))
            await conn.execute(text(f"ALTER TABLE {table} ADD CONSTRAINT {constraint} "
                                    f"FOREIGN KEY ({column}) REFERENCES {retired}(id)"))
        await conn.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(128) PRIMARY KEY)"))
        await conn.execute(text("INSERT INTO alembic_version VALUES ('20261130_zone_local_bin_codes')"))
    async with AsyncSessionFactory() as db:
        store = StoreModel(id=uuid.uuid4(), store_code="UPGRADE-TEST", store_name="Migration preservation", status="ACTIVE")
        supplier = SupplierModel(id=uuid.uuid4(), supplier_name="Upgrade test supplier",
            registered_company_name="Upgrade test supplier", vendor_type="Manufacturer", industry="Test", gstin="UPGRADE-TEST")
        db.add_all([store, supplier])
        await db.flush()
        # A plain INSERT names only these columns, so columns added by later migrations are not required yet.
        await db.execute(insert(StoreManagerUserModel.__table__).values(id=uuid.uuid4(), store_id=store.id,
            employee_id="UPGRADE-TEST", username="upgrade-test", full_name="Migration preservation",
            email="upgrade@example.invalid", role="ADMIN", applications=["WMS"],
            password_hash=hash_password(secrets.token_urlsafe(24)), status="ACTIVE"))
        db.add_all([
            SupplierUserModel(id=uuid.uuid4(), supplier_id=supplier.id, username="upgrade-supplier",
                password_hash=hash_password(secrets.token_urlsafe(24)), must_change_password=False),
            PurchaseOrderModel(id=uuid.uuid4(), po_number="UPGRADE-TEST", supplier_id=supplier.id,
                supplier_name=supplier.supplier_name, status="SENT")])
        await db.commit()
    async with engine.begin() as conn:
        await seed_every_table(conn)
    return await capture()


async def seed_every_table(conn):
    """Add two rows per table. References are not enforced, as with old production rows."""
    await conn.execute(text("SET LOCAL session_replication_role = replica"))
    columns = (await conn.execute(text("""
        SELECT c.table_name, c.column_name, c.udt_name, c.character_maximum_length
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER'
          AND c.table_name <> 'alembic_version' ORDER BY c.table_name, c.ordinal_position"""))).all()
    tables = {}
    for table, column, kind, length in columns:
        tables.setdefault(table, []).append((column, kind, length))
    for table, fields in tables.items():
        if table in BUSINESS_TABLES:
            continue
        for number in (1, 2):
            values = []
            for _, kind, length in fields:
                if kind == "uuid":
                    values.append("gen_random_uuid()")
                elif kind in {"varchar", "text", "bpchar"}:
                    values.append("'" + secrets.token_hex(16)[:length or 32] + "'")
                elif kind in {"json", "jsonb"}:
                    values.append(f"""'{{"row": {number}}}'""")
                elif kind == "bool":
                    values.append("true")
                elif kind in {"date", "timestamp", "timestamptz", "time"}:
                    values.append(f"CAST(TIMESTAMP '2026-01-0{number} 10:00:00' AS {kind})")
                elif kind == "bytea":
                    values.append(f"decode('0{number}ff', 'hex')")
                elif kind.startswith("_"):
                    values.append("'{}'")
                else:
                    values.append(str(number))
            names = ", ".join(f'"{name}"' for name, *_ in fields)
            await conn.exec_driver_sql(f'INSERT INTO "{table}" ({names}) VALUES ({", ".join(values)})')


async def capture():
    async with engine.connect() as conn:
        names = (await conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
                                         "AND tablename <> 'alembic_version' ORDER BY 1"))).scalars().all()
        return {name: [json.loads(row) for row in (await conn.execute(text(
            f'SELECT row_to_json(t)::text FROM "{name}" t'))).scalars()] for name in names}


async def schema():
    """Columns, constraints, indexes and triggers, to detect any schema change."""
    async with engine.connect() as conn:
        queries = (
            "SELECT table_name, column_name, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public'",
            "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace",
            "SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'",
            "SELECT tgrelid::regclass::text, tgname FROM pg_trigger WHERE NOT tgisinternal",
            "SELECT version_num FROM alembic_version",
        )
        return [sorted(map(repr, (await conn.exec_driver_sql(query)).all())) for query in queries]


async def rewind():
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE alembic_version SET version_num = '20261223_staff_supplier_link'"))


async def check_references():
    async with engine.connect() as conn:
        for table, column, _, retired, current in RETIRED_REFERENCES:
            found = (await conn.execute(text("""
                SELECT DISTINCT CAST(CAST(c.confrelid AS regclass) AS text) FROM pg_constraint c
                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
                WHERE c.contype = 'f' AND c.conrelid = to_regclass(:t) AND a.attname = :c"""),
                {"t": table, "c": column})).scalars().all()
            assert found == [current], f"{table}.{column} references {found}, expected {current}"


def compare(before, after, extra_rows_in=()):
    """Every earlier value must be unchanged. New columns may appear."""
    for table, rows in before.items():
        keys = set().union(*rows) if rows else set()
        old = sorted(json.dumps(row, sort_keys=True) for row in rows)
        new = sorted(json.dumps({k: v for k, v in row.items() if k in keys}, sort_keys=True) for row in after[table])
        if table in extra_rows_in:
            new = [row for row in new if row in old]
        assert old == new, f"Records changed in {table}"


def start_api():
    """Start the real application with production settings and wait until it is ready."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    # The disposable cluster trusts local connections; production settings only require a long password.
    url = os.environ["DATABASE_URL"].replace("warehub_test@", f"warehub_test:{secrets.token_urlsafe(24)}@", 1)
    env = dict(os.environ, DATABASE_URL=url, ENVIRONMENT="production", PUBLIC_APP_URL="https://rehearsal.invalid",
               CORS_ALLOW_ORIGINS='["https://rehearsal.invalid"]', AUTH_COOKIE_SECURE="true")
    with tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace") as log:
        process = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
            "--port", str(port), "--no-access-log"], cwd=SERVICE, env=env, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(120):
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/health/ready", timeout=2) as response:
                        assert response.status == 200
                        return
                except OSError:
                    if process.poll() is not None:
                        break
                    time.sleep(0.5)
            log.seek(0)
            raise AssertionError("API did not become ready:\n" + log.read()[-4000:])
        finally:
            process.terminate()
            process.wait(timeout=30)


def migrate():
    subprocess.run([sys.executable, "-m", "scripts.migrate_production"], cwd=SERVICE, check=True)


def run(step):
    async def once():
        try:
            return await step
        finally:
            await engine.dispose()
    return asyncio.run(once())


if __name__ == "__main__":
    before = run(prepare())
    assert all(before.values()), [table for table, rows in before.items() if not rows]
    migrate()
    after = run(capture())
    compare(before, after, extra_rows_in={UNITS})
    run(check_references())
    migrated = run(schema())
    start_api()
    assert run(schema()) == migrated, "Starting the API changed the database schema"
    assert run(capture()) == after, "Starting the API changed stored records"
    run(rewind())
    migrate()
    assert run(schema()) == migrated, "Repeating the migration changed the schema"
    compare(after, run(capture()))
    print(f"Upgrade, API start and repeated upgrade preserved {sum(map(len, before.values()))} records in {len(before)} tables.")
