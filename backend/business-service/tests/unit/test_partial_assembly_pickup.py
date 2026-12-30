"""A requisition can be picked up in parts: what is in stock now, the rest when it arrives."""
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.database.session import AsyncSessionFactory
from app.main import app
from app.modules.procurement.infrastructure.persistence.models import MaterialModel, MaterialStockModel
from app.modules.receiving.infrastructure.persistence.models import GrnModel
from app.modules.storage.infrastructure.persistence.models import (
    AssemblyRequisitionItemModel, AssemblyRequisitionModel, AssemblyStockReservationModel,
    InventoryLocationBalanceModel, PickupTaskModel, PutawayTaskModel, StorageLocationModel,
)
from app.modules.store.infrastructure.persistence.models import StoreBinModel, StoreModel, StoreZoneModel
from tests.auth_support import database_session_headers

pytestmark = pytest.mark.asyncio
BASE = "/api/v1/assembly-requisitions"


async def add_store(db, code):
    store = StoreModel(id=uuid.uuid4(), store_code=code, store_name=f"Store {code}", warehouse_id="MAIN",
                       store_type="RAW_MATERIAL", status="ACTIVE")
    db.add(store)
    await db.flush()
    zone = StoreZoneModel(id=uuid.uuid4(), store_id=store.id, zone_code=f"{code}-Z01", zone_name="Z", status="ACTIVE")
    db.add(zone)
    await db.flush()
    bin_ = StoreBinModel(id=uuid.uuid4(), store_id=store.id, zone_id=zone.id, bin_code="BIN-001", bin_name="Bin",
                         rack="R", shelf="S", capacity=Decimal(100), occupied_quantity=Decimal(0), status="ACTIVE")
    db.add(bin_)
    await db.flush()
    location = StorageLocationModel(id=uuid.uuid4(), location_code=f"LOC-{code}", warehouse_id="MAIN",
                                    store_id=store.id, zone_id=zone.id, bin_id=bin_.id, zone=zone.zone_code, rack="R",
                                    bin="BIN-001", capacity=Decimal(100), occupied_quantity=Decimal(0), active=True)
    db.add(location)
    await db.flush()
    return store, location


async def put_in_stock(db, material, location, quantity):
    grn = GrnModel(id=uuid.uuid4(), grn_number=f"GRN-{uuid.uuid4().hex[:6]}", warehouse_id="MAIN", status="COMPLETED")
    db.add(grn)
    await db.flush()
    task = PutawayTaskModel(id=uuid.uuid4(), task_number=f"PT-{uuid.uuid4().hex[:6]}", grn_id=grn.id,
                            grn_number=grn.grn_number, item_code=material, material_name=material,
                            quantity=quantity, uom="PCS", warehouse_id="MAIN", status="PUTAWAY_COMPLETED",
                            created_by="test", created_at=datetime.now(timezone.utc))
    db.add(task)
    await db.flush()
    balance = await db.scalar(select(InventoryLocationBalanceModel).where(
        InventoryLocationBalanceModel.material_code == material,
        InventoryLocationBalanceModel.storage_location_id == location.id))
    if balance:
        balance.quantity += quantity
        balance.available_quantity += quantity
    else:
        db.add(InventoryLocationBalanceModel(
            id=uuid.uuid4(), material_code=material, material_name=material, warehouse_id="MAIN",
            storage_location_id=location.id, quantity=quantity, available_quantity=quantity, uom="PCS",
            last_putaway_task_id=task.id, last_grn_number=grn.grn_number,
            updated_at=datetime.now(timezone.utc)))
    stock = await db.scalar(select(MaterialStockModel).where(MaterialStockModel.material_code == material))
    stock.on_hand += quantity
    stock.available += quantity


async def seed(lines):
    async with AsyncSessionFactory() as db:
        other, _ = await add_store(db, "PP-A")  # also has a BIN-001
        store, location = await add_store(db, "PP-B")
        requisition = AssemblyRequisitionModel(
            id=uuid.uuid4(), requisition_number="AR-PARTIAL", warehouse_id="MAIN", department="Assembly",
            requested_by="assembly", priority="MEDIUM", required_date=date.today(), status="PENDING")
        db.add(requisition)
        await db.flush()
        for code, needed, in_stock in lines:
            material = MaterialModel(id=uuid.uuid4(), material_code=code, material_name=code, category="Raw Materials",
                                     base_uom="PCS", status="Active")
            db.add(material)
            await db.flush()
            db.add(MaterialStockModel(id=uuid.uuid4(), material_id=material.id, material_code=code, material_name=code,
                                      category="Raw Materials", on_hand=0, allocated=0, available=0, uom="PCS",
                                      warehouse_id="MAIN"))
            db.add(AssemblyRequisitionItemModel(id=uuid.uuid4(), requisition_id=requisition.id, material_id=material.id,
                                                material_code=code, material_name=code,
                                                requested_quantity=Decimal(needed), uom="PCS"))
            await db.flush()
            if in_stock:
                await put_in_stock(db, code, location, Decimal(in_stock))
        await db.commit()
        return requisition.id, store.id, other.id, location


async def open_tasks(requisition_id):
    async with AsyncSessionFactory() as db:
        return (await db.scalars(select(PickupTaskModel).where(
            PickupTaskModel.requisition_id == requisition_id, PickupTaskModel.status != "COMPLETED"))).all()


async def stock_of(code):
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel).where(MaterialStockModel.material_code == code))
        shelf = await db.scalar(select(func.sum(InventoryLocationBalanceModel.available_quantity)).where(
            InventoryLocationBalanceModel.material_code == code))
        return stock.on_hand, stock.available, stock.allocated, shelf


async def clients(store_id):
    transport = ASGITransport(app=app)
    warehouse = AsyncClient(transport=transport, base_url="http://test",
                            headers=await database_session_headers("WAREHOUSE"))
    keeper = AsyncClient(transport=transport, base_url="http://test",
                         headers=await database_session_headers("STORE_MANAGER", store_id=store_id))
    return warehouse, keeper


@pytest.mark.parametrize("reserve_first", [False, True])
async def test_battery_goes_first_and_ram_completes_the_pickup(reserve_first):
    req_id, store_id, other_id, location = await seed([("BATTERY", 1, 1), ("RAM", 1, 0)])
    warehouse, keeper = await clients(store_id)
    async with warehouse, keeper:
        async def view():
            response = await warehouse.get(f"{BASE}/{req_id}")
            assert response.status_code == 200, response.text
            data = response.json()
            return data, {item["materialCode"]: item for item in data["items"]}

        if reserve_first:
            assert (await warehouse.post(f"{BASE}/{req_id}/reserve-stock")).status_code == 200
        data, _ = await view()
        assert data["canAssignStore"] is True and data["suggestedStoreId"] == str(store_id)

        # A store without the Battery on its shelves cannot be given the pickup.
        assert (await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(other_id)})).status_code == 400
        assigned = await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(store_id)})
        assert assigned.status_code == 200, assigned.text
        assert len(assigned.json()["tasks"]) == 1 and "RAM" in assigned.json()["pending"][0]
        # Clicking again must not hand the Battery out twice.
        assert (await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(store_id)})).status_code == 400
        data, items = await view()
        assert data["status"] == "ASSIGNED_TO_STORE" and data["canAssignStore"] is False
        assert (items["BATTERY"]["pickupStatus"], items["RAM"]["pickupStatus"]) == ("ASSIGNED_TO_STORE", "PENDING")

        async def pick():
            [task] = await open_tasks(req_id)
            response = await keeper.post(f"/api/storage/pickup-tasks/{task.id}/complete", json={
                "material_scan": task.material_code, "zone_scan": "BIN-001", "quantity": 1})
            assert response.status_code == 200, response.text
            return task.material_code

        assert await pick() == "BATTERY"
        data, items = await view()
        assert data["status"] == "PARTIALLY_PICKED_UP" and float(data["totalShortage"]) == 1
        assert (items["BATTERY"]["pickupStatus"], items["RAM"]["pickupStatus"]) == ("PICKED_UP", "PENDING")
        progress = data["pickupProgress"]
        assert (progress["status"], progress["picked_quantity"], progress["requested_quantity"]) == ("PARTIAL", 1, 2)
        assert await stock_of("BATTERY") == (0, 0, 0, 0)
        shortage = await warehouse.post(f"{BASE}/{req_id}/create-material-request")
        assert [(i["material_code"], i["quantity"]) for i in shortage.json()["items"]] == [("RAM", 1)]

        async with AsyncSessionFactory() as db:
            await put_in_stock(db, "RAM", location, Decimal(1))
            await db.commit()
        data, _ = await view()
        assert data["canAssignStore"] is True and "now in stock" in data["availabilityMessage"]
        assigned = await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(store_id)})
        assert assigned.status_code == 200 and assigned.json()["pending"] == []
        assert (await view())[0]["status"] == "PARTIALLY_PICKED_UP"
        assert await pick() == "RAM"
        data, _ = await view()
        assert data["status"] == "PICKED_UP" and data["pickupProgress"]["status"] == "COMPLETED"
        assert data["canAssignStore"] is False and float(data["totalShortage"]) == 0
        assert await stock_of("RAM") == (0, 0, 0, 0)
        assert (await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(store_id)})).status_code == 409


async def test_one_material_in_two_pickups_keeps_reservations_right():
    req_id, store_id, _, location = await seed([("SCREW", 10, 6)])
    warehouse, keeper = await clients(store_id)
    async with warehouse, keeper:
        for expected in (6, 4):
            assert (await warehouse.post(f"{BASE}/{req_id}/reserve-stock")).status_code == 200
            async with AsyncSessionFactory() as db:
                assert await db.scalar(select(func.sum(AssemblyStockReservationModel.reserved_quantity)).where(
                    AssemblyStockReservationModel.status == "RESERVED FOR ASSEMBLY")) == expected
            assert (await stock_of("SCREW"))[1:3] == (0, expected)
            assigned = await warehouse.post(f"{BASE}/{req_id}/assign-store", json={"store_id": str(store_id)})
            assert assigned.status_code == 200, assigned.text
            [task] = await open_tasks(req_id)
            assert task.requested_quantity == expected
            picked = await keeper.post(f"/api/storage/pickup-tasks/{task.id}/complete", json={
                "material_scan": "SCREW", "zone_scan": "BIN-001", "quantity": expected})
            assert picked.status_code == 200, picked.text
            assert await stock_of("SCREW") == (0, 0, 0, 0)
            status = (await warehouse.get(f"{BASE}/{req_id}")).json()["status"]
            assert status == ("PARTIALLY_PICKED_UP" if expected == 6 else "PICKED_UP")
            if expected == 6:
                async with AsyncSessionFactory() as db:
                    await put_in_stock(db, "SCREW", location, Decimal(4))
                    await db.commit()
