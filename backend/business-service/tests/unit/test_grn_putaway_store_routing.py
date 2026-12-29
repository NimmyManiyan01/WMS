"""Putaway tasks go to the store chosen when the dock was allocated."""
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.database.session import AsyncSessionFactory
from app.modules.dock.infrastructure.persistence.models import DockAllocationRequestModel
from app.modules.gate.infrastructure.persistence.models import GateEntryModel
from app.modules.receiving.infrastructure.persistence.models import GrnBatchModel, GrnLineModel, GrnModel
from app.modules.receiving.infrastructure.persistence.repository_impl import SqlAlchemyGrnRepository
from app.modules.storage.infrastructure.persistence.models import PutawayTaskModel
from app.modules.store.infrastructure.persistence.models import StoreModel


@pytest.mark.asyncio
async def test_completed_grn_creates_putaway_for_the_allocated_store():
    now = datetime.now(timezone.utc)
    async with AsyncSessionFactory() as db:
        # Both stores match the material category, so guessing would pick the older one.
        older, chosen = (StoreModel(id=uuid.uuid4(), store_code=code, store_name=code, warehouse_id="MAIN",
            store_type="RAW_MATERIAL", store_manager_name=manager, status="ACTIVE", created_at=created)
            for code, manager, created in (("STR-A", "likith", now - timedelta(days=30)), ("STR-B", "ranju", now)))
        # The same vehicle delivered to the other store earlier.
        old_visit, visit = (GateEntryModel(id=uuid.uuid4(), gate_entry_number=number, po_number="PO-1",
            vehicle_number="KA02AH1459", driver_name="Driver", po_document_path="test", status="DOCK_ASSIGNED",
            security_officer_id="gate") for number in ("GE-OLD", "GE-NEW"))
        db.add_all([older, chosen, old_visit, visit])
        await db.flush()
        for entry, store in ((visit, chosen), (old_visit, older)):
            db.add(DockAllocationRequestModel(existing_gate_pass_id=entry.gate_entry_number,
                vehicle_number=entry.vehicle_number, security_approved_at=now, priority="NORMAL",
                status="DOCK_ASSIGNED", assigned_store_id=store.id,
                assigned_store_manager_username=store.store_manager_name, assigned_by="warehouse", assigned_at=now))
            await db.flush()
        grn = GrnModel(id=uuid.uuid4(), grn_number="GRN-1", po_number="PO-1", gate_entry_id=visit.id,
            vehicle_number=visit.vehicle_number, warehouse_id="MAIN", dock_number="RM-01", status="DRAFT")
        line = GrnLineModel(id=uuid.uuid4(), grn_id=grn.id, item_code="MAT-1", material_name="Battery",
            material_category="Raw Materials", uom="PCS", ordered_quantity=Decimal(1),
            received_quantity=Decimal(1), good_quantity=Decimal(1), quality_approved_quantity=Decimal(1))
        db.add(grn)
        await db.flush()
        db.add(line)
        await db.flush()
        db.add(GrnBatchModel(id=uuid.uuid4(), grn_line_id=line.id, batch_number="LOT-1",
            batch_quantity=Decimal(1), created_by="grn"))
        await db.commit()
        grn_id, chosen_id = grn.id, chosen.id

    async with AsyncSessionFactory() as db:
        await SqlAlchemyGrnRepository(db).complete_grn_posting(grn_id, "grn")
        await db.commit()
        task = (await db.scalars(select(PutawayTaskModel).where(PutawayTaskModel.grn_id == grn_id))).one()
        assert (task.destination_store_id, task.assigned_to) == (chosen_id, "ranju")
        assert task.status == "PUTAWAY_PENDING"


@pytest.mark.asyncio
async def test_rejected_material_is_not_put_away_and_good_material_is():
    from httpx import ASGITransport, AsyncClient
    from app.main import create_app
    from app.modules.procurement.infrastructure.persistence.models import MaterialStockModel
    from app.modules.store.infrastructure.persistence.models import StoreBinModel, StoreZoneModel
    from tests.auth_support import database_session_headers

    now = datetime.now(timezone.utc)
    async with AsyncSessionFactory() as db:
        store = StoreModel(id=uuid.uuid4(), store_code="STR-B", store_name="B", warehouse_id="MAIN",
            store_type="RAW_MATERIAL", store_manager_name="ranju", status="ACTIVE")
        grn = GrnModel(id=uuid.uuid4(), grn_number="GRN-2", po_number="PO-2", warehouse_id="MAIN", status="DRAFT")
        db.add_all([store, grn])
        await db.flush()
        zone = StoreZoneModel(id=uuid.uuid4(), store_id=store.id, zone_code="STR-B-Z01", zone_name="Z", status="ACTIVE")
        db.add(zone)
        await db.flush()
        # Another store uses the same bin code, as every store starts at BIN-001.
        other = StoreModel(id=uuid.uuid4(), store_code="STR-A", store_name="A", warehouse_id="MAIN",
            store_type="RAW_MATERIAL", store_manager_name="Likith", status="ACTIVE")
        db.add(other)
        await db.flush()
        other_zone = StoreZoneModel(id=uuid.uuid4(), store_id=other.id, zone_code="STR-A-Z01", zone_name="Z", status="ACTIVE")
        db.add(other_zone)
        await db.flush()
        own_bin_id = uuid.uuid4()
        for bin_id, owner, bin_zone in ((uuid.uuid4(), other, other_zone), (own_bin_id, store, zone)):
            db.add(StoreBinModel(id=bin_id, store_id=owner.id, zone_id=bin_zone.id, bin_code="BIN-001",
                bin_name="Bin", rack="R", shelf="S", capacity=Decimal(100), occupied_quantity=Decimal(0), status="ACTIVE"))
            await db.flush()
        good = GrnLineModel(id=uuid.uuid4(), grn_id=grn.id, item_code="MAT-GOOD", material_name="Battery",
            uom="PCS", ordered_quantity=Decimal(1), received_quantity=Decimal(1), good_quantity=Decimal(1),
            quality_approved_quantity=Decimal(1))
        db.add_all([good, GrnLineModel(id=uuid.uuid4(), grn_id=grn.id, item_code="MAT-BAD", material_name="Ram",
            uom="PCS", ordered_quantity=Decimal(1), received_quantity=Decimal(1), good_quantity=Decimal(0),
            damaged_quantity=Decimal(1), rejected_quantity=Decimal(1))])
        await db.flush()
        db.add(GrnBatchModel(id=uuid.uuid4(), grn_line_id=good.id, batch_number="LOT-GOOD",
            batch_quantity=Decimal(1), created_by="grn"))
        await db.commit()
        grn_id, store_id = grn.id, store.id

    async with AsyncSessionFactory() as db:
        await SqlAlchemyGrnRepository(db).complete_grn_posting(grn_id, "grn")
        await db.commit()
        tasks = (await db.scalars(select(PutawayTaskModel).where(PutawayTaskModel.grn_id == grn_id))).all()
        assert [task.item_code for task in tasks] == ["MAT-GOOD"]
        # A task created before this rule existed, then cancelled.
        cancelled = PutawayTaskModel(id=uuid.uuid4(), task_number="PT-BAD", grn_id=grn_id, grn_number="GRN-2",
            item_code="MAT-BAD", batch_number="UNBATCHED-MAT-BAD", material_name="Ram", quantity=Decimal(1),
            uom="PCS", warehouse_id="MAIN", destination_store_id=store_id, status="CANCELLED",
            created_by="grn", created_at=now)
        db.add(cancelled)
        await db.commit()
        good_id, bad_id = str(tasks[0].id), str(cancelled.id)

    manager = await database_session_headers("STORE_MANAGER", store_id=store_id)
    base = "/api/storage/putaway-tasks"
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test", headers=manager) as http:
        listed = await http.get(base)
        assert listed.status_code == 200 and good_id in {task["id"] for task in listed.json()}
        assert (await http.post(f"{base}/{bad_id}/start")).status_code == 409
        assert (await http.put(f"{base}/{bad_id}/location", json={"store_id": str(store_id)})).status_code == 409
        for body in ({"task_id": bad_id, "grn_qr_code": "LOT-GOOD"}, {"grn_qr_code": "MAT-BAD"}):
            refused = await http.post(f"{base}/execute-putaway", json={**body, "bin_qr_code": "BIN-001", "quantity": 1})
            assert refused.status_code == 409, refused.text
        for scan in ('{"type":"STORE_BIN","bin_code":"BIN-001"}', "BIN-001", str(own_bin_id)):
            for body in ({"bin_scan": scan}, {"bin_scan": scan, "store_id": str(store_id)}):
                found = await http.post(f"{base}/resolve-bin-qr", json=body)
                assert found.status_code == 200, found.text
                assert found.json()["bin_id"] == str(own_bin_id)
        stored = await http.post(f"{base}/execute-putaway", json={"task_id": good_id, "grn_qr_code": "LOT-GOOD",
            "bin_qr_code": "BIN-001", "quantity": 1})
        assert stored.status_code == 200, stored.text
    async with AsyncSessionFactory() as db:
        assert (await db.get(PutawayTaskModel, uuid.UUID(good_id))).status == "PUTAWAY_COMPLETED"
        on_hand = dict((await db.execute(select(MaterialStockModel.material_code, MaterialStockModel.on_hand))).all())
        assert on_hand["MAT-GOOD"] == 1 and not on_hand.get("MAT-BAD")
