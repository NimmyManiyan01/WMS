"""Checkpoint 4 defects: original probes plus transactional positive/negative cases."""
import asyncio
from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, func
from app.main import app
from app.database.session import AsyncSessionFactory
from app.modules.dispatch.infrastructure.persistence.models import (
    DispatchModel, DispatchItemModel, DispatchStockAllocationModel, DispatchGateExceptionModel, DriverModel, VehicleModel,
)
from app.modules.procurement.infrastructure.persistence.models import MaterialModel, MaterialStockModel, FinishedGoodsRequestModel
from app.modules.storage.infrastructure.persistence.models import (
    StorageLocationModel, InventoryLocationBalanceModel, PutawayTaskModel, InventoryMovementHistoryModel,
)
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreZoneModel, StoreBinModel
from app.modules.assembly.infrastructure.persistence.models import BillOfMaterialsModel, BillOfMaterialsItemModel, AssemblyOrderModel
from tests.auth_support import verified_session_headers

# Keep the five exact, formerly failing probes in default regression discovery.
from tests.checkpoint4_probes import (
    test_dispatch_cannot_reserve_stock_that_does_not_exist,
    test_gate_exit_requires_loading_and_final_verification,
    test_assembly_does_not_invent_product_or_production_quantity,
    test_outbound_gate_exception_frontend_endpoints_exist,
    test_dispatch_frontend_stock_dependencies_are_accessible,
)


async def stock_fixture(quantity=10):
    now = datetime.now(timezone.utc)
    async with AsyncSessionFactory() as db:
        async def add(model, **values):
            row = model(id=uuid.uuid4(), **values); db.add(row); await db.flush(); return row
        material = await add(MaterialModel, material_code="FG-CP4", material_name="Verified product", category="Finished Goods", base_uom="PCS", status="Active")
        store = await add(StoreModel, store_code="FG-CP4-STORE", store_name="Pilot Finished Goods Store", store_type="FINISHED_GOODS", warehouse_id="PILOT")
        raw = await add(StoreModel, store_code="RAW-CP4", store_name="Raw Store", store_type="RAW_MATERIAL", warehouse_id="PILOT")
        zone = await add(StoreZoneModel, store_id=store.id, zone_code="CP4-ZONE", zone_name="FG zone")
        bin_row = await add(StoreBinModel, store_id=store.id, zone_id=zone.id, bin_code="CP4-BIN", bin_name="FG bin", capacity=100, occupied_quantity=quantity)
        location = await add(StorageLocationModel, location_code="CP4-LOCATION", warehouse_id="PILOT", store_id=store.id,
            zone_id=zone.id, bin_id=bin_row.id, zone=zone.zone_code, rack="CP4-RACK", bin="CP4-BIN", capacity=100, occupied_quantity=quantity)
        put = await add(PutawayTaskModel, task_number="CP4-RECEIPT", item_code=material.material_code, material_name=material.material_name,
            quantity=quantity, uom="PCS", warehouse_id="PILOT", destination_store_id=store.id, destination_location_id=location.id,
            status="PUTAWAY_COMPLETED", created_by="fixture", created_at=now, completed_at=now)
        await add(InventoryLocationBalanceModel, material_code=material.material_code, material_name=material.material_name,
            warehouse_id="PILOT", storage_location_id=location.id, quantity=quantity, available_quantity=quantity,
            uom="PCS", last_putaway_task_id=put.id, last_grn_number="CP4-RECEIPT", updated_at=now)
        await add(MaterialStockModel, material_id=material.id, material_code=material.material_code, material_name=material.material_name,
            category="Finished Goods", warehouse_id="PILOT", on_hand=quantity, allocated=0, available=quantity, uom="PCS")
        driver = await add(DriverModel, driver_name="Registered pilot driver", license_number="CP4-LICENSE", phone="9876543210", status="AVAILABLE")
        vehicle = await add(VehicleModel, vehicle_number="CP4-VEHICLE", status="AVAILABLE")
        await db.commit()
        return str(driver.id), str(vehicle.id), str(raw.id)


async def make_order(client, quantity=10, *, items=None):
    response = await client.post("/api/dispatches", json={"order_number": "CP4-" + uuid.uuid4().hex,
        "customer_name": "Pilot customer", "warehouse_id": "PILOT", "destination": "Recorded customer address",
        "items": items or [{"material_code": "FG-CP4", "material_name": "Verified product", "quantity_ordered": quantity,
                            "quantity_available": 999, "uom": "PCS", "bin": "CP4-BIN"}]})
    assert response.status_code == 201, response.text
    assert all(item["quantity_reserved"] == 0 for item in response.json()["items"])
    return response.json()["id"]


async def ready_order(client, driver, vehicle):
    identifier = await make_order(client)
    for path, body in [
        ("reserve-stock", None), ("picking", None),
        ("pick-items", {"items": [{"material_code": "FG-CP4", "quantity_picked": 10}]}),
        ("pack", None), ("pack-items", {"items": [{"material_code": "FG-CP4", "quantity_packed": 10}]}),
        ("driver", {"driver_id": driver}), ("vehicle", {"vehicle_id": vehicle}), ("route", {"route_code": "PILOT-ROUTE"}),
        ("loading/start", None), ("loading/verify", None), ("verify", None),
    ]:
        response = await client.post(f"/api/dispatches/{identifier}/{path}", **({"json": body} if body else {}))
        assert response.status_code == 200, (path, response.text)
    return identifier


async def test_dispatch_reads_are_fg_scoped_without_write_privilege():
    _, _, raw_id = await stock_fixture()
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        stores = await client.get("/api/v1/stores")
        assert stores.status_code == 200
        assert [row["store_code"] for row in stores.json()] == ["FG-CP4-STORE"]
        balances = await client.get("/api/storage/putaway-tasks/inventory-locations")
        assert balances.status_code == 200 and len(balances.json()) == 1
        assert (await client.get(f"/api/storage/putaway-tasks/inventory-locations?store_id={raw_id}")).status_code == 403
        assert (await client.post("/api/v1/stores", json={})).status_code == 403
        assert (await client.patch(f"/api/v1/assembly/orders/{uuid.uuid4()}/status", json={"status": "IN_PROGRESS"})).status_code == 403


@pytest.mark.parametrize("same_order", [False, True])
async def test_concurrent_reservations_and_duplicate_attempts_are_atomic(same_order):
    await stock_fixture()
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        first = await make_order(client, 6)
        second = first if same_order else await make_order(client, 6)
        responses = await asyncio.gather(client.post(f"/api/dispatches/{first}/reserve-stock"), client.post(f"/api/dispatches/{second}/reserve-stock"))
        assert sorted(response.status_code for response in responses) == [200, 409], [r.text for r in responses]
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel))
        balance = await db.scalar(select(InventoryLocationBalanceModel))
        assert (stock.on_hand, stock.allocated, stock.available) == (Decimal(10), Decimal(6), Decimal(4))
        assert balance.available_quantity == Decimal(4)
        assert await db.scalar(select(func.sum(DispatchStockAllocationModel.quantity))) == Decimal(6)


async def test_failed_multiline_reservation_rolls_back_every_line():
    await stock_fixture()
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        items = [{"material_code": "FG-CP4", "material_name": "Verified product", "quantity_ordered": 6, "quantity_available": 999} for _ in range(2)]
        identifier = await make_order(client, items=items)
        assert (await client.post(f"/api/dispatches/{identifier}/reserve-stock")).status_code == 409
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel))
        assert (stock.available, stock.allocated) == (Decimal(10), Decimal(0))
        assert (await db.scalar(select(InventoryLocationBalanceModel))).available_quantity == Decimal(10)
        assert await db.scalar(select(func.count(DispatchStockAllocationModel.id))) == 0
        assert (await db.get(DispatchModel, uuid.UUID(identifier))).status == "DRAFT"


async def test_cancellation_releases_reservations_once():
    await stock_fixture()
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        identifier = await make_order(client)
        assert (await client.post(f"/api/dispatches/{identifier}/reserve-stock")).status_code == 200
        for _ in range(2):
            assert (await client.post(f"/api/dispatches/{identifier}/cancel")).status_code == 200
        assert (await client.post(f"/api/dispatches/{identifier}/reserve-stock")).status_code == 409
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel))
        assert (stock.on_hand, stock.available, stock.allocated) == (Decimal(10), Decimal(10), Decimal(0))
        assert (await db.scalar(select(InventoryLocationBalanceModel))).available_quantity == Decimal(10)
        assert (await db.scalar(select(DispatchStockAllocationModel))).status == "RELEASED"


@pytest.mark.parametrize("corruption", ["unloaded", "invalid_status", "unroadworthy"])
async def test_gate_rejects_incomplete_or_invalid_ready_records(corruption):
    driver, vehicle, _ = await stock_fixture()
    dispatch = await verified_session_headers("DISPATCH")
    gate = await verified_session_headers("GATE_SECURITY")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=dispatch) as client:
        identifier = await ready_order(client, driver, vehicle)
        async with AsyncSessionFactory() as db:
            if corruption == "unloaded":
                (await db.scalar(select(DispatchItemModel))).quantity_loaded = 0
            elif corruption == "invalid_status":
                (await db.get(DispatchModel, uuid.UUID(identifier))).status = "LOADING_STARTED"
            else:
                (await db.get(VehicleModel, uuid.UUID(vehicle))).insurance_valid = False
            await db.commit()
        response = await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate)
        assert response.status_code == 409, response.text
    async with AsyncSessionFactory() as db:
        assert (await db.scalar(select(MaterialStockModel))).on_hand == Decimal(10)
        assert (await db.scalar(select(DispatchStockAllocationModel))).status == "RESERVED"


async def test_gate_mismatch_resolution_and_exit_preserve_physical_inventory():
    driver, vehicle, _ = await stock_fixture()
    dispatch = await verified_session_headers("DISPATCH", username="cp4-dispatch")
    gate = await verified_session_headers("GATE_SECURITY", username="cp4-gate")
    warehouse = await verified_session_headers("WAREHOUSE")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=dispatch) as client:
        identifier = await ready_order(client, driver, vehicle)
        report = {"verification_result": "VEHICLE_MISMATCH", "mismatch_reason": "Gate plate requires recheck", "actual_vehicle": "OBSERVED-PLATE"}
        path = f"/api/v1/dispatch/{identifier}"
        assert (await client.post(path + "/report-mismatch", json=report, headers=warehouse)).status_code == 403
        response = await client.post(path + "/report-mismatch", json=report, headers=gate)
        assert response.status_code == 200, response.text
        assert response.json()["status"] == "OPEN"
        detail = (await client.get(path)).json()
        assert detail["status"] == "GATE_EXIT_MISMATCH" and detail["active_exception"]["mismatch_reason"] == report["mismatch_reason"]
        assert (await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate)).status_code == 409
        resolution = {"resolution_action": "CONFIRM_CLEARED", "resolution_notes": "Assigned vehicle and driver rechecked"}
        assert (await client.post(path + "/resolve-mismatch", json=resolution, headers=gate)).status_code == 403
        resolved = await client.post(path + "/resolve-mismatch", json=resolution)
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["status"] == "RESOLVED"
        assert (await client.post(f"/api/dispatches/{identifier}/dispatch")).status_code == 403
        assert (await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate,
            json={"vehicle_verified": False, "driver_verified": True})).status_code == 409
        exited = await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate,
            json={"vehicle_verified": True, "driver_verified": True, "remarks": "Verified at gate"})
        assert exited.status_code == 200, exited.text
        assert exited.json()["gate_exit"]["security_officer_id"] == "cp4-gate"
        assert (await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate)).status_code == 409
    async with AsyncSessionFactory() as db:
        stock = await db.scalar(select(MaterialStockModel))
        balance = await db.scalar(select(InventoryLocationBalanceModel))
        assert (stock.on_hand, stock.allocated, stock.available, balance.quantity, balance.available_quantity) == (0, 0, 0, 0, 0)
        assert (await db.scalar(select(DispatchStockAllocationModel))).status == "SHIPPED"
        assert (await db.scalar(select(StorageLocationModel))).occupied_quantity == 0
        assert (await db.scalar(select(StoreBinModel))).occupied_quantity == 0
        assert (await db.scalar(select(DispatchGateExceptionModel))).resolved_by == "cp4-dispatch"
        history = (await db.scalars(select(InventoryMovementHistoryModel))).all()
        assert len(history) == 1 and history[0].quantity == Decimal(10) and history[0].performed_by == "cp4-gate"


@pytest.mark.parametrize("registered", [False, True])
async def test_gate_manifest_replacement_requires_registered_transport(registered):
    driver, vehicle, _ = await stock_fixture()
    dispatch = await verified_session_headers("DISPATCH")
    gate = await verified_session_headers("GATE_SECURITY")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=dispatch) as client:
        identifier = await ready_order(client, driver, vehicle)
        path = f"/api/v1/dispatch/{identifier}"
        response = await client.post(path + "/report-mismatch", headers=gate, json={
            "verification_result": "VEHICLE_MISMATCH", "mismatch_reason": "Replacement vehicle at gate",
            "actual_vehicle": "CP4-REPLACEMENT"})
        assert response.status_code == 200, response.text
        if registered:
            async with AsyncSessionFactory() as db:
                db.add(VehicleModel(id=uuid.uuid4(), vehicle_number="CP4-REPLACEMENT", status="AVAILABLE"))
                await db.commit()
        response = await client.post(path + "/resolve-mismatch", json={
            "resolution_action": "UPDATE_MANIFEST", "resolution_notes": "Registered replacement checked",
            "new_vehicle_number": "CP4-REPLACEMENT"})
        assert response.status_code == (200 if registered else 409), response.text
        detail = (await client.get(path)).json()
        assert detail["status"] == ("READY_FOR_GATE_EXIT" if registered else "GATE_EXIT_MISMATCH")
        async with AsyncSessionFactory() as db:
            old = await db.get(VehicleModel, uuid.UUID(vehicle))
            assert old.status == ("AVAILABLE" if registered else "ASSIGNED")
            if registered:
                replacement = await db.scalar(select(VehicleModel).where(VehicleModel.vehicle_number == "CP4-REPLACEMENT"))
                assert detail["vehicle_id"] == str(replacement.id) and replacement.status == "ASSIGNED"
        exited = await client.post(f"/api/dispatches/{identifier}/dispatch", headers=gate,
            json={"vehicle_verified": True, "driver_verified": True})
        assert exited.status_code == (200 if registered else 409), exited.text


async def test_telemetry_is_unavailable_until_recorded_and_returns_actual_values():
    headers = await verified_session_headers("DISPATCH")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        identifier = await make_order(client)
        async with AsyncSessionFactory() as db:
            row = await db.get(DispatchModel, uuid.UUID(identifier))
            row.current_location, row.eta_minutes = "Bangalore Origin", 180  # unverified legacy defaults
            await db.commit()
        response = (await client.get(f"/api/dispatches/{identifier}")).json()
        assert response["current_location"] is None and response["eta_minutes"] is None
        async with AsyncSessionFactory() as db:
            row = await db.get(DispatchModel, uuid.UUID(identifier))
            row.current_location, row.eta_minutes, row.remaining_distance_km = "Recorded customer yard", 17, Decimal("4.25")
            row.telemetry_recorded_at = datetime.now(timezone.utc)
            await db.commit()
        response = (await client.get(f"/api/dispatches/{identifier}")).json()
        assert (response["current_location"], response["eta_minutes"], response["remaining_distance_km"]) == ("Recorded customer yard", 17, 4.25)


@pytest.mark.parametrize("status,expected", [("SENT_TO_ASSEMBLY", True), ("DRAFT", False), ("CANCELLED", False)])
async def test_production_requirements_use_only_approved_database_demand(status, expected):
    async with AsyncSessionFactory() as db:
        demand = FinishedGoodsRequestModel(request_number="CP4-DEMAND", finished_goods_code="VALVE-CP4", finished_goods_name="Approved pilot valve",
            quantity=7, required_date=date.today(), requested_by="procurement", status=status)
        bom = BillOfMaterialsModel(bom_number="CP4-BOM", product_code=demand.finished_goods_code, product_name=demand.finished_goods_name, status="ACTIVE")
        bom.items.append(BillOfMaterialsItemModel(material_code="CP4-COMPONENT", material_name="Database component", quantity_per_unit=2, uom="PCS"))
        db.add_all([demand, bom]); await db.commit()
    headers = await verified_session_headers("ASSEMBLY_MANAGER")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=headers) as client:
        first = await client.get("/api/v1/assembly/orders")
        assert first.status_code == 200, first.text
        assert (await client.get("/api/v1/assembly/orders")).status_code == 200
    async with AsyncSessionFactory() as db:
        orders = (await db.scalars(select(AssemblyOrderModel))).all()
        assert len(orders) == int(expected)
        if expected:
            assert orders[0].product_name == "Approved pilot valve" and orders[0].planned_quantity == Decimal(7)
            assert orders[0].items[0]["quantity"] == 14
