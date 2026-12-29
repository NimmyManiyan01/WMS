"""A store manager can put finished goods away from the Putaway Tasks page."""
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.database.session import AsyncSessionFactory
from app.main import create_app
from app.modules.assembly.infrastructure.persistence.models import AssemblyFinishedGoodsModel, AssemblyOrderModel
from app.modules.procurement.infrastructure.persistence.models import (
    FinishedGoodsRequestModel,
    MaterialIssueModel,
    MaterialRequestModel,
    PickTaskModel,
)
from app.modules.storage.infrastructure.persistence.models import InventoryLocationBalanceModel, PutawayTaskModel
from app.modules.store.infrastructure.persistence.models import StoreBinModel, StoreModel, StoreZoneModel
from tests.auth_support import database_session_headers


@pytest.mark.asyncio
async def test_finished_good_without_grn_is_stored_from_the_putaway_page():
    now = datetime.now()
    store_id, zone_id, bin_id, req_id, pick_id, issue_id, order_id, fg_id, task_id = (uuid.uuid4() for _ in range(9))
    qr, second_qr, second_id = "FG-QR|FG-LAPTOP|SN-TEST-0001", "FG-QR|FG-LAPTOP|SN-TEST-0002", uuid.uuid4()
    rows = [
        StoreModel(id=store_id, store_code="STR-FG", store_name="Finished Goods Store", warehouse_id="WH-01",
            store_type="FINISHED_GOODS", status="ACTIVE"),
        StoreZoneModel(id=zone_id, store_id=store_id, zone_code="FG-ZONE-01", zone_name="Z", status="ACTIVE"),
        StoreBinModel(id=bin_id, store_id=store_id, zone_id=zone_id, bin_code="BIN-FG-01", bin_name="Bin",
            capacity=Decimal(100), occupied_quantity=Decimal(0), status="ACTIVE"),
        MaterialRequestModel(id=req_id, request_number="MR-T", warehouse_id="MAIN", department="Assembly",
            requested_by="tester", status="ISSUED", required_date=now.date(), created_at=now),
        PickTaskModel(id=pick_id, task_number="PT-T", request_id=req_id, request_number="MR-T", warehouse_id="MAIN",
            department="Assembly", items=[], status="COMPLETED", created_by="warehouse"),
        MaterialIssueModel(id=issue_id, issue_number="MI-T", pick_task_id=pick_id, request_id=req_id,
            department="Assembly", items=[], issued_by="warehouse", received_by="assembly", issued_at=now),
        AssemblyOrderModel(id=order_id, order_number="AO-T", material_request_id=req_id, pick_task_id=pick_id,
            material_issue_id=issue_id, request_number="FGR-T", department="Assembly", product_name="Laptop",
            status="COMPLETED", planned_quantity=Decimal(2), completed_quantity=Decimal(2), created_by="assembly"),
        AssemblyFinishedGoodsModel(id=fg_id, assembly_order_id=order_id, product_code="FG-LAPTOP", product_name="Laptop",
            quantity=Decimal(2), warehouse_id="WH-01", location_code="FG", on_hand_before=Decimal(0),
            on_hand_after=Decimal(0)),
        *(FinishedGoodsRequestModel(id=uuid.uuid4(), request_number=number, warehouse_id="MAIN",
            finished_goods_code="LAPTOP", finished_goods_name="Laptop", quantity=Decimal(2), required_date=now.date(),
            requested_by="procurement", status="IN_PROGRESS") for number in ("FGR-T", "FGR-OTHER")),
        *(PutawayTaskModel(id=tid, task_number=f"PUT-{tid.hex[:8]}", finished_goods_id=fg_id, item_code="FG-LAPTOP",
            material_name="Laptop", quantity=Decimal(1), uom="PCS", warehouse_id="WH-01",
            destination_store_id=store_id, destination_zone_id=zone_id, destination_bin_id=bin_id,
            destination_bin_code="BIN-FG-01", status="PUTAWAY_PENDING", created_by="assembly",
            placement_metadata={"unit_qr": code, "unit_serial": code.split("|")[2]},
            created_at=datetime.now(timezone.utc)) for tid, code in ((task_id, qr), (second_id, second_qr))),
    ]
    async with AsyncSessionFactory() as db:
        for row in rows:
            db.add(row)
            await db.flush()
        await db.commit()

    manager = await database_session_headers("STORE_MANAGER", store_id=store_id)
    base = "/api/storage/putaway-tasks"
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test", headers=manager) as http:
        listed = {task["id"]: task for task in (await http.get(base)).json()}
        assert listed[str(task_id)]["material_qr"] == qr
        found = await http.post(f"{base}/resolve-grn-qr", json={"qr_code": qr})
        assert found.status_code == 200, found.text
        stored = await http.post(f"{base}/execute-putaway", json={"task_id": str(task_id), "grn_qr_code": qr,
            "bin_qr_code": "BIN-FG-01", "quantity": 1})
        assert stored.status_code == 200, stored.text

        # One of two units is stored: Procurement sees it as partial but cannot release it yet.
        buyer = await database_session_headers("PROCUREMENT")
        requests = "/api/v1/procurement/finished-goods-requests"
        partial = next(r for r in (await http.get(requests, headers=buyer)).json() if r["request_number"] == "FGR-T")
        assert (partial["status"], partial["stored_quantity"], partial["quantity"]) == ("IN_PROGRESS", 1, 2)
        release = f"{requests}/{partial['id']}/ready-to-dispatch"
        assert (await http.post(release, headers=buyer)).status_code == 409
        # Laptops stored for another request must not count towards this one.
        other = next(r for r in (await http.get(requests, headers=buyer)).json() if r["request_number"] == "FGR-OTHER")
        assert other["stored_quantity"] == 0

        stored = await http.post(f"{base}/execute-putaway", json={"task_id": str(second_id), "grn_qr_code": second_qr,
            "bin_qr_code": "BIN-FG-01", "quantity": 1})
        assert stored.status_code == 200, stored.text
        assert (await http.post(release, headers=buyer)).status_code == 200

        # The request says LAPTOP in MAIN; the stock is FG-LAPTOP in WH-01, and screens call its bin BIN-001.
        team = await database_session_headers("DISPATCH")

        async def step(path, body=None, headers=team, method="POST"):
            done = await http.request(method, path, json=body, headers=headers)
            assert done.status_code in (200, 201), f"{path}: {done.text}"
            return done.json()

        driver = await step("/api/drivers", {"driver_name": "Ravi", "license_number": "KA0120260001", "phone": "9876543210"})
        vehicle = await step("/api/vehicles", {"vehicle_number": "KA01AB1234", "vehicle_type": "Truck", "capacity_kg": 1000})
        order = await step("/api/dispatches", {"finished_goods_request_id": partial["id"], "order_number": "FGR-T",
            "customer_name": "Customer", "warehouse_id": "MAIN", "items": [{"material_code": "LAPTOP",
            "material_name": "Laptop", "quantity_ordered": 2, "uom": "PCS", "bin": "BIN-001"}]})
        line = order["items"][0]
        assert (order["warehouse_id"], line["material_code"], line["bin"]) == ("WH-01", "FG-LAPTOP", "BIN-FG-01")
        path = f"/api/dispatches/{order['id']}"
        await step(f"{path}/reserve-stock")
        await step(f"{path}/picking")
        await step(f"{path}/pick-items", {"items": [{"id": line["id"], "quantity_picked": 2}]})
        await step(f"{path}/pack")
        await step(f"{path}/pack-items", {"items": [{"id": line["id"], "quantity_packed": 2}]})
        await step(f"{path}/driver", {"driver_id": driver["id"]})
        await step(f"{path}/vehicle", {"vehicle_id": vehicle["id"]})
        await step(f"{path}/route", {"route_code": "R1"})
        await step(f"{path}/loading/start")
        await step(f"{path}/loading/verify")
        assert (await step(f"{path}/verify"))["status"] == "READY_FOR_GATE_EXIT"
        gate = await database_session_headers("GATE_SECURITY")
        left = await step(f"{path}/dispatch", {"vehicle_verified": True, "driver_verified": True}, headers=gate)
        assert left["status"] == "DISPATCHED"

    async with AsyncSessionFactory() as db:
        assert (await db.get(PutawayTaskModel, task_id)).status == "PUTAWAY_COMPLETED"
        assert (await db.get(AssemblyFinishedGoodsModel, fg_id)).status == "PUTAWAY_COMPLETED"
        balance = (await db.scalars(select(InventoryLocationBalanceModel))).one()
        assert (balance.material_code, balance.quantity) == ("FG-LAPTOP", 0)
