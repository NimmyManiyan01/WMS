"""Rehearse the additive upgrade on synthetic records in a disposable database."""
import asyncio
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import uuid
from urllib.parse import urlsplit

from sqlalchemy import insert, text

from app.database.session import engine, AsyncSessionFactory
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreManagerUserModel
from app.modules.procurement.infrastructure.persistence.models import SupplierModel, SupplierUserModel, PurchaseOrderModel
from app.security.passwords import hash_password

SERVICE = Path(__file__).resolve().parents[2]
BUSINESS_TABLES = ["store", "store_manager_user", "supplier", "supplier_user", "purchase_order"]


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
    return await capture()


async def capture():
    async with engine.connect() as conn:
        return {name: (await conn.execute(text(f'SELECT row_to_json(t)::text FROM "{name}" t ORDER BY id'))).scalars().all()
                for name in BUSINESS_TABLES}


if __name__ == "__main__":
    before = asyncio.run(prepare())
    subprocess.run([sys.executable, "-m", "scripts.migrate_production"], cwd=SERVICE, check=True)
    after = asyncio.run(capture())
    # Additive columns may appear; every value that existed before must be unchanged.
    for table, rows in before.items():
        old, new = [json.loads(row) for row in rows], [json.loads(row) for row in after[table]]
        assert len(old) == len(new), f"{table} row count changed"
        for was, now in zip(old, new):
            assert {key: now.get(key) for key in was} == was, "Business records changed during authentication migration"
    print("Upgrade preserved all seeded test account hashes, IDs, relationships, and purchase-order fields.")
