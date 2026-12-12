"""Tests cannot read .env credentials or connect to an application database."""
import os
from urllib.parse import urlsplit
import pytest
from httpx import AsyncClient

url = os.environ.get("TEST_DATABASE_URL", "")
parsed = urlsplit(url)
if parsed.hostname != "127.0.0.1" or not parsed.path.startswith("/warehub_test_"):
    raise pytest.UsageError("Use scripts/test_isolated.py; an isolated TEST_DATABASE_URL is required")
os.environ["DATABASE_URL"] = url
os.environ["ENVIRONMENT"] = "test"
os.environ["KAFKA_ENABLED"] = "false"
os.environ["CORS_ALLOW_ORIGINS"] = '["http://test"]'
os.environ["PUBLIC_APP_URL"] = "http://test"
os.environ["AUTH_COOKIE_SECURE"] = "false"

from sqlalchemy import text
from app.database.base import Base
from app.database.session import engine
from app.main import create_app

_initialized = False

@pytest.fixture(autouse=True)
async def isolated_schema():
    from tests.auth_support import _cache
    _cache.clear()
    global _initialized
    async with engine.begin() as connection:
        if not _initialized:
            await connection.run_sync(Base.metadata.create_all)
            _initialized = True
        names = ', '.join('"' + table.name + '"' for table in Base.metadata.tables.values())
        if names:
            await connection.execute(text('TRUNCATE TABLE ' + names + ' RESTART IDENTITY CASCADE'))
        # Stable managed catalog data required by finished-goods workflows.
        await connection.execute(text("""
            INSERT INTO finished_goods_uom_option
                (id, code, normalized_code, created_by, created_at)
            SELECT gen_random_uuid(), code, code, 'TEST_FIXTURE', CURRENT_TIMESTAMP
            FROM (VALUES ('PCS'), ('KG'), ('MTR'), ('LTR'), ('BOX'), ('SET'), ('TON'), ('PACK')) AS uoms(code)
        """))
    yield


@pytest.fixture(autouse=True)
async def legacy_test_sessions(monkeypatch, isolated_schema, request):
    """Translate legacy test principals into real DB-backed session tokens.

    This adapter is limited to legacy integration/unit tests. Security tests
    deliberately bypass it so spoofed role headers and mock tokens remain
    negative test inputs to the real authentication stack. Prompt E2E tests
    also bypass it and provision explicit, verified database sessions.
    """
    if request.node.nodeid.startswith("tests/security/") or any(
        f"test_e2e_prompt{n}_pytest.py" in request.node.nodeid for n in range(5, 14)
    ):
        yield
        return

    from tests.auth_support import secure_headers

    original_request = AsyncClient.request

    async def request_with_real_test_session(self, method, url, *args, **kwargs):
        headers = dict(kwargs.get("headers") or {})
        authorization = next((v for k, v in headers.items() if k.lower() == "authorization"), "")
        legacy_identity = authorization.lower().startswith("bearer mock-jwt-") or any(
            key.lower() in {"x-user-roles", "x-user-role"} for key in headers
        )
        if legacy_identity:
            identity = await secure_headers(headers)
            headers = {k: v for k, v in headers.items() if not k.lower().startswith("x-user-")}
            headers.update(identity)
            kwargs["headers"] = headers
        return await original_request(self, method, url, *args, **kwargs)

    monkeypatch.setattr(AsyncClient, "request", request_with_real_test_session)
    yield


@pytest.fixture(autouse=True)
async def prompt_starting_records(isolated_schema, request):
    """Each prompt receives an independent starting checkpoint."""
    node = request.node.nodeid
    if not any(f"test_e2e_prompt{n}_pytest.py" in node for n in range(5, 14)):
        return

    from datetime import date
    from decimal import Decimal
    import uuid
    from app.database.session import AsyncSessionFactory
    from app.modules.procurement.infrastructure.persistence.models import (
        MaterialModel, MaterialRequestItemModel, MaterialRequestModel, SupplierModel, SupplierContactModel,
    )
    from app.modules.storage.infrastructure.persistence.models import (
        AssemblyRequisitionItemModel, AssemblyRequisitionModel,
    )

    async with AsyncSessionFactory() as db:
        motor = MaterialModel(material_code="MAT-MOTOR-001", material_name="Motor",
            category="Electrical", base_uom="PCS", status="Active")
        db.add(motor)
        await db.flush()
        ar_id = uuid.uuid4()
        ar = AssemblyRequisitionModel(id=ar_id, requisition_number="AR-2026-0002",
            warehouse_id="Main Warehouse", department="Assembly", requested_by="scenario",
            priority="HIGH", required_date=date.today(), status="PENDING")
        ar.items.append(AssemblyRequisitionItemModel(material_id=motor.id,
            material_code=motor.material_code, material_name=motor.material_name,
            requested_quantity=Decimal("10"), reserved_quantity=Decimal("6"),
            issued_quantity=Decimal("0"), uom="PCS"))
        mr = MaterialRequestModel(request_number="MR-202609-0001", warehouse_id="Main Warehouse",
            department="Assembly", requested_by="scenario", status="Submitted", priority="HIGH",
            required_date=date.today(), remarks="Shortage fulfillment for Assembly Requisition AR-2026-0002",
            attachments=[], approval_history=[])
        mr.items.append(MaterialRequestItemModel(material_id=motor.id, material_code=motor.material_code,
            material_name=motor.material_name, quantity=Decimal("4"), uom="PCS", is_custom=False))
        supplier = SupplierModel(supplier_name="E2E Motor Supplier",
            registered_company_name="E2E Scenario Supplier Pvt Ltd", vendor_type="Manufacturer",
            category=["Electrical"], industry="Power", gstin="29SCENARIO001Z5",
            supplier_code="SUP-SCENARIO-001", main_materials=[motor.material_code], status="Active")
        db.add_all([ar, mr, supplier])
        await db.flush()
        db.add(SupplierContactModel(supplier_id=supplier.id,
            primary_contact_name="Scenario Supplier", primary_email="supplier@example.invalid", phone="9876543299"))
        await db.commit()

    prompt = next(n for n in range(5, 14) if f"test_e2e_prompt{n}_pytest.py" in node)
    if prompt >= 8:
        from tests.e2e_scenarios import seed_checkpoint
        await seed_checkpoint(prompt)
