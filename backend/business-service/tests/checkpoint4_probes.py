"""Explicit Checkpoint 4 diagnostic probes, outside default test discovery.

These originally reproduced five functional blockers and are also imported by
the correction regression tests. Run only through scripts/test_isolated.py.
"""
from datetime import date
import uuid
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, func
from app.main import app
from app.database.session import AsyncSessionFactory
from app.modules.procurement.infrastructure.persistence.models import MaterialRequestModel, MaterialStockModel
from app.modules.storage.infrastructure.persistence.models import AssemblyRequisitionModel, AssemblyRequisitionItemModel, InventoryLocationBalanceModel
from app.modules.assembly.infrastructure.persistence.models import AssemblyOrderModel
from tests.auth_support import verified_session_headers


async def create_dispatch(client):
    response = await client.post("/api/dispatches", json={"order_number": "CP4-ORDER", "customer_name": "Pilot customer",
        "items": [{"material_code": "CP4-NO-STOCK", "material_name": "Missing stock", "quantity_ordered": 10,
                   "quantity_available": 10, "uom": "PCS"}]})
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def test_dispatch_cannot_reserve_stock_that_does_not_exist():
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        identifier = await create_dispatch(client)
        response = await client.post(f"/api/dispatches/{identifier}/reserve-stock")
    async with AsyncSessionFactory() as db:
        assert await db.scalar(select(func.count(MaterialStockModel.id))) == 0
        assert await db.scalar(select(func.count(InventoryLocationBalanceModel.id))) == 0
    assert response.status_code in {400, 409, 422}, f"Reserved nonexistent stock: {response.status_code} {response.text}"


async def test_gate_exit_requires_loading_and_final_verification():
    dispatch_headers = await verified_session_headers("DISPATCH")
    gate_headers = await verified_session_headers("GATE_SECURITY")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=dispatch_headers) as client:
        identifier = await create_dispatch(client)
        response = await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate_headers)
    assert response.status_code == 409, f"Gate exit accepted a DRAFT with zero loaded quantity: {response.status_code} {response.text}"


async def test_assembly_does_not_invent_product_or_production_quantity():
    async with AsyncSessionFactory() as db:
        mr = MaterialRequestModel(request_number="CP4-MR", department="Assembly", requested_by="pilot", warehouse_id="PILOT",
            required_date=date.today(), status="Submitted", remarks="Source CP4-AR")
        ar = AssemblyRequisitionModel(requisition_number="CP4-AR", requested_by="pilot", required_date=date.today(), status="COMPLETED")
        ar.items.append(AssemblyRequisitionItemModel(material_code="CP4-COMPONENT", material_name="Pilot component",
            requested_quantity=7, reserved_quantity=7, issued_quantity=7, uom="PCS"))
        db.add_all([mr, ar]); await db.commit()
    headers = await verified_session_headers("ASSEMBLY_MANAGER")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        response = await client.get("/api/v1/assembly/orders")
        assert response.status_code == 200, response.text
    async with AsyncSessionFactory() as db:
        orders = (await db.scalars(select(AssemblyOrderModel))).all()
        assert not any(order.product_name == "PUMP-100" and order.planned_quantity == 10 for order in orders), "Runtime backfill invented PUMP-100 x 10 without a finished-goods request"


async def test_outbound_gate_exception_frontend_endpoints_exist():
    headers = await verified_session_headers("GATE_SECURITY")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        response = await client.post(f"/api/v1/dispatch/{uuid.uuid4()}/report-mismatch",
            json={"verification_result": "VEHICLE_MISMATCH", "mismatch_reason": "Pilot verification"})
    assert response.status_code != 404 or response.json().get("detail") != "Not Found", "Frontend report-mismatch URL has no backend route (404 Not Found)"


async def test_dispatch_frontend_stock_dependencies_are_accessible():
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        paths = ("/api/v1/stores", "/api/storage/putaway-tasks/inventory-locations")
        statuses = {path: (await client.get(path)).status_code for path in paths}
    assert all(code == 200 for code in statuses.values()), f"Dispatch Orders stock-loading dependencies are forbidden: {statuses}"
