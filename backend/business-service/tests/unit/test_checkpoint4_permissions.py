"""Approved single-organization pilot Warehouse permissions, using real sessions."""
from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, func

from app.main import app
from app.database.session import AsyncSessionFactory
from app.modules.procurement.infrastructure.persistence.models import MaterialModel, MaterialStockModel, FinishedGoodsRequestModel
from app.modules.storage.infrastructure.persistence.models import (
    AssemblyRequisitionModel, AssemblyRequisitionItemModel, PickupTaskModel,
    InventoryIssueTransactionModel, InventoryMovementHistoryModel,
)
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreZoneModel
from app.modules.assembly.infrastructure.persistence.models import AssemblyOrderModel, AssemblyQualityInspectionModel
from tests.auth_support import verified_session_headers


async def seed_issue(*, assigned=True):
    async with AsyncSessionFactory() as db:
        store = StoreModel(id=uuid.uuid4(), store_code="CP4-A", store_name="Pilot Store A", warehouse_id="PILOT")
        other = StoreModel(id=uuid.uuid4(), store_code="CP4-B", store_name="Pilot Store B", warehouse_id="PILOT")
        material = MaterialModel(id=uuid.uuid4(), material_code="CP4-MATERIAL", material_name="Pilot component", category="Mechanical", base_uom="PCS", status="Active")
        db.add_all([store, other, material]); await db.flush()
        zone = StoreZoneModel(id=uuid.uuid4(), store_id=store.id, zone_code="CP4-ZA", zone_name="Source zone")
        wrong_zone = StoreZoneModel(id=uuid.uuid4(), store_id=other.id, zone_code="CP4-ZB", zone_name="Other store zone")
        req = AssemblyRequisitionModel(id=uuid.uuid4(), requisition_number="CP4-AR", requested_by="assembly", required_date=date.today(),
            status="ASSIGNED_TO_STORE" if assigned else "PENDING", assigned_store_id=store.id if assigned else None,
            assigned_by="warehouse-approver" if assigned else None)
        req.items.append(AssemblyRequisitionItemModel(material_id=material.id, material_code=material.material_code,
            material_name=material.material_name, requested_quantity=10, reserved_quantity=10, issued_quantity=0, uom="PCS"))
        stock = MaterialStockModel(material_id=material.id, material_code=material.material_code, material_name=material.material_name,
            category=material.category, on_hand=20, allocated=10, available=10, uom="PCS", warehouse_id="PILOT")
        db.add_all([zone, wrong_zone, req, stock]); await db.flush()
        task = PickupTaskModel(id=uuid.uuid4(), task_number="CP4-PICK", requisition_id=req.id, requisition_number=req.requisition_number,
            store_id=store.id, store_code=store.store_code, store_name=store.store_name, material_code=material.material_code,
            material_name=material.material_name, requested_quantity=10, picked_quantity=0, assigned_by="warehouse-approver")
        db.add(task); await db.commit()
        return task.id, zone.zone_code, wrong_zone.zone_code


async def test_warehouse_cross_store_reads_do_not_create_production():
    await seed_issue()
    async with AsyncSessionFactory() as db:
        db.add(FinishedGoodsRequestModel(request_number="CP4-FGR", finished_goods_name="Pilot product", quantity=7,
            required_date=date.today(), requested_by="procurement", status="SENT_TO_ASSEMBLY"))
        await db.commit()
    headers = await verified_session_headers("WAREHOUSE")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        response = await client.get("/api/v1/stores")
        assert response.status_code == 200, response.text
        assert {row["store_code"] for row in response.json()} == {"CP4-A", "CP4-B"}
        for path in ("/api/v1/assembly-requisitions", "/api/v1/assembly/orders", "/api/v1/assembly/finished-goods",
                     "/api/v1/procurement/material-requests", "/api/storage/putaway-tasks/inventory-locations"):
            response = await client.get(path)
            assert response.status_code == 200, (path, response.text)
    async with AsyncSessionFactory() as db:
        assert await db.scalar(select(func.count(AssemblyOrderModel.id))) == 0
        assert await db.scalar(select(func.count(AssemblyQualityInspectionModel.id))) == 0


async def test_warehouse_cannot_execute_production_or_dispatch():
    headers = await verified_session_headers("WAREHOUSE")
    identifier = str(uuid.uuid4())
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        actions = [
            ("PATCH", f"/api/v1/assembly/orders/{identifier}/status", {"status": "IN_PROGRESS"}),
            ("PUT", f"/api/v1/assembly/orders/{identifier}/consumption", {}),
            ("PUT", f"/api/v1/assembly/orders/{identifier}/quality-inspection", {}),
            ("POST", "/api/dispatches", {}),
            ("POST", f"/api/dispatches/{identifier}/reserve-stock", {}),
            ("POST", f"/api/dispatches/{identifier}/loading/verify", {}),
            ("POST", f"/api/dispatches/{identifier}/dispatch", {}),
        ]
        for method, path, body in actions:
            response = await client.request(method, path, json=body)
            assert response.status_code == 403, (path, response.text)
        assert (await client.get("/api/v1/assembly/dashboard")).status_code == 403
        assert (await client.get(f"/api/v1/assembly/orders/{identifier}/quality-inspection")).status_code == 404


async def test_warehouse_issues_only_assigned_materials_with_stock_audit():
    task_id, zone, wrong_zone = await seed_issue()
    headers = await verified_session_headers("WAREHOUSE")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        started = await client.post(f"/api/storage/pickup-tasks/{task_id}/start")
        assert started.status_code == 200, started.text
        body = {"material_scan": "CP4-MATERIAL", "zone_scan": wrong_zone, "quantity": 10}
        assert (await client.post(f"/api/storage/pickup-tasks/{task_id}/complete", json=body)).status_code == 422
        body["zone_scan"] = zone
        completed = await client.post(f"/api/storage/pickup-tasks/{task_id}/complete", json=body)
        assert completed.status_code == 200, completed.text
        assert (await client.post(f"/api/storage/pickup-tasks/{task_id}/complete", json=body)).status_code == 409
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel))
        assert (stock.on_hand, stock.allocated, stock.available) == (Decimal(10), Decimal(0), Decimal(10))
        txs = (await db.scalars(select(InventoryIssueTransactionModel))).all()
        assert len(txs) == 1 and txs[0].quantity == Decimal(10)
        movement = await db.scalar(select(InventoryMovementHistoryModel))
        assert movement.user_role == "WAREHOUSE" and movement.warehouse_id == "PILOT"


async def test_warehouse_cannot_issue_unapproved_requisition():
    task_id, zone, _ = await seed_issue(assigned=False)
    headers = await verified_session_headers("WAREHOUSE")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        assert (await client.post(f"/api/storage/pickup-tasks/{task_id}/start")).status_code == 403
        response = await client.post(f"/api/storage/pickup-tasks/{task_id}/complete",
            json={"material_scan": "CP4-MATERIAL", "zone_scan": zone, "quantity": 10})
        assert response.status_code == 403
    async with AsyncSessionFactory() as db:
        assert (await db.scalar(select(MaterialStockModel))).on_hand == Decimal(20)
        assert await db.scalar(select(func.count(InventoryIssueTransactionModel.id))) == 0


async def test_gate_security_can_only_execute_gate_exit_in_dispatch_module():
    from app.security.permissions import permissions_for
    from app.security.policy import required_permission
    assert required_permission("/api/dispatches/id/dispatch", "POST", "dispatch_order") == "gate:exit"
    assert "gate:exit" in permissions_for("GATE_SECURITY")
    assert "gate:exit" not in permissions_for("WAREHOUSE")
    assert "dispatch:write" in permissions_for("DISPATCH")
    headers = await verified_session_headers("GATE_SECURITY")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        for action in ("reserve-stock", "picking", "pack", "loading/start", "loading/verify"):
            assert (await client.post(f"/api/dispatches/{uuid.uuid4()}/{action}")).status_code == 403
