"""Disposable historical checkpoint data for the prompt regression scenarios.

These are independent checkpoint tests, not an ordered suite. Upstream records
are seeded explicitly; the HTTP actions in each prompt run against real services.
No application database, exported customer data, or auth override is used.
"""
from datetime import date, datetime, timezone
from decimal import Decimal
import uuid

from sqlalchemy import select
from app.database.session import AsyncSessionFactory
from app.modules.procurement.infrastructure.persistence import models as p
from app.modules.gate.infrastructure.persistence import models as g
from app.modules.receiving.infrastructure.persistence import models as r
from app.modules.storage.infrastructure.persistence import models as s
from app.modules.store.infrastructure.persistence import models as st
from app.modules.assembly.infrastructure.persistence import models as a

ELEC_ID = uuid.UUID("9e93cb84-e799-424c-a0e5-ce06175222ec")
FG_ID = uuid.UUID("053b329e-3092-4786-b280-48fd8b8c20b5")
BATCH = "LOT-MAT-MOTOR-001-20260924-ACF3"
BOM = [("CASING", 10, "PCS"), ("IMPELLER", 10, "PCS"), ("MOTOR", 10, "PCS"),
       ("SEAL", 10, "PCS"), ("BEARING", 20, "SET"), ("ORING", 20, "PCS"),
       ("COUPLING", 10, "PCS"), ("FASTENER", 10, "KIT")]


async def seed_checkpoint(prompt):
    now = datetime.now(timezone.utc)
    async with AsyncSessionFactory() as db:
        async def add(model, **values):
            record = model(**values)
            db.add(record)
            await db.flush()
            return record

        mr = await db.scalar(select(p.MaterialRequestModel))
        mr.status = "Converted to RFQ"
        ar = await db.scalar(select(s.AssemblyRequisitionModel))
        supplier = await db.scalar(select(p.SupplierModel))
        motor = await db.scalar(select(p.MaterialModel))
        elec = await add(st.StoreModel, id=ELEC_ID, store_code="STR-1E6BD7",
            store_name="Electrical Store", warehouse_id="Main Warehouse", status="ACTIVE")
        zone = await add(st.StoreZoneModel, store_id=elec.id, zone_code="ELE-Z01-2E34", zone_name="Electrical")
        rfq = await add(p.RfqModel, rfq_number="RFQ-2026-0001", rfq_date=date.today(),
            material_request_number=mr.request_number, warehouse="Main Warehouse",
            procurement_officer="scenario", status="COMPLETED", selected_supplier_id=supplier.id)
        po = await add(p.PurchaseOrderModel, po_number="PO-2026-0001", rfq_id=rfq.id,
            supplier_id=supplier.id, supplier_name=supplier.supplier_name, status="APPROVED")
        asn = await add(p.AsnModel, asn_number="ASN-20260924-0001", po_id=str(po.id),
            po_number=po.po_number, supplier_id=supplier.id, status="SUBMITTED", vehicle_number="KA-01-E-2026")
        ge = await add(g.GateEntryModel, gate_entry_number="GE-20260924-E3A989", po_id=po.id,
            asn_id=asn.id, po_number=po.po_number, vehicle_number=asn.vehicle_number,
            driver_name="Scenario Driver", po_document_path="scenario.pdf", security_officer_id="scenario",
            assigned_dock_id="DK-0CE4", status="DOCK_ASSIGNED" if prompt == 8 else "RECEIVING_COMPLETED")
        await add(g.DockModel, dock_number="DK-0CE4", warehouse_id="Main Warehouse",
            dock_type="RECEIVING", capacity=1, status="OCCUPIED" if prompt == 8 else "AVAILABLE")
        grn = await add(r.GrnModel, grn_number="GRN-20260924-0003", po_id=po.id,
            po_number=po.po_number, asn_id=asn.id, asn_number=asn.asn_number,
            gate_entry_id=ge.id, supplier_name=supplier.supplier_name, dock_number="DK-0CE4",
            warehouse_id="Main Warehouse", status="COMPLETED")
        line = await add(r.GrnLineModel, grn_id=grn.id, item_code=motor.material_code,
            material_name="Motor", uom="PCS", ordered_quantity=4, received_quantity=4,
            good_quantity=4, damaged_quantity=0, accepted_quantity=4, rejected_quantity=0,
            quality_approved_quantity=4, quality_result="PASSED")
        batch = await add(r.GrnBatchModel, grn_line_id=line.id, batch_number=BATCH,
            batch_quantity=4, created_by="scenario")
        await add(g.DockAssignmentModel, gate_entry_id=ge.id, asn_id=asn.id, po_id=po.id,
            vehicle_number=asn.vehicle_number, dock_number="DK-0CE4", assigned_store_id=elec.id,
            assigned_store_code=elec.store_code, assigned_store_name=elec.store_name,
            assigned_by="scenario", prepared_grn_id=grn.id,
            dock_released_at=now if prompt >= 9 else None)
        if prompt == 8:
            await add(r.GrnBatchQrModel, batch_id=batch.id, item_code=motor.material_code,
                qr_code="QR-MAT-MOTOR-001", qr_payload="MAT-MOTOR-001 | 4.0000 PCS")
            await db.commit()
            return

        put = await add(s.PutawayTaskModel, task_number="PT-20260924-65F7", grn_id=grn.id,
            grn_number=grn.grn_number, item_code=motor.material_code, material_name="Motor",
            batch_number=BATCH, quantity=4, uom="PCS", warehouse_id="Main Warehouse",
            destination_store_id=elec.id, destination_zone_id=zone.id,
            status="PUTAWAY_COMPLETED", completed_at=now, created_at=now, created_by="scenario")
        await add(s.PutawayMovementModel, putaway_task_id=put.id, material_scan=motor.material_code,
            location_scan=zone.zone_code, material_code=motor.material_code, material_name="Motor",
            source_location="RECEIVING_AREA", destination_location=zone.zone_code, batch_lot=BATCH,
            confirmed_quantity=4, uom="PCS", inventory_available_before=0, inventory_available_after=4,
            confirmed_by="scenario", confirmed_at=now)
        await add(r.InventoryReceiptPostingModel, grn_id=grn.id, grn_number=grn.grn_number,
            item_code=motor.material_code, on_hand_before=6, on_hand_after=10,
            posted_quantity=4, posted_by="scenario", posted_at=now)
        await add(p.MaterialStockModel, material_id=motor.id, material_code=motor.material_code,
            material_name="Motor", category="Electrical", on_hand=10 if prompt == 9 else 90,
            allocated=6 if prompt == 9 else 0, available=4 if prompt == 9 else 90, uom="PCS", warehouse_id="Main Warehouse")
        if prompt == 9:
            await db.commit()
            return

        ar.status = "COMPLETED"
        ar.assigned_store_id = elec.id
        ar.assigned_store_code = elec.store_code
        items = []
        for name, quantity, uom in BOM:
            code = f"MAT-{name}-001"
            material = motor if name == "MOTOR" else await add(p.MaterialModel,
                material_code=code, material_name=name.title(), category="Mechanical", base_uom=uom, status="Active")
            item = await db.scalar(select(s.AssemblyRequisitionItemModel).where(
                s.AssemblyRequisitionItemModel.requisition_id == ar.id,
                s.AssemblyRequisitionItemModel.material_code == code))
            if item is None:
                item = await add(s.AssemblyRequisitionItemModel, requisition_id=ar.id,
                    material_id=material.id, material_code=code, material_name=name.title(),
                    requested_quantity=quantity, uom=uom)
            item.reserved_quantity = quantity
            item.issued_quantity = quantity
            await add(s.AssemblyStockReservationModel, requisition_id=ar.id, requisition_item_id=item.id,
                requisition_number=ar.requisition_number, material_code=code, material_name=name.title(),
                required_quantity=quantity, reserved_quantity=quantity, uom=uom, reserved_by="scenario",
                store_id=elec.id, store_code=elec.store_code)
            pickup = await add(s.PickupTaskModel, task_number=f"PICK-{name}", requisition_id=ar.id,
                requisition_number=ar.requisition_number, store_id=elec.id, store_code=elec.store_code,
                store_name=elec.store_name, material_code=code, material_name=name.title(),
                requested_quantity=quantity, picked_quantity=quantity, uom=uom,
                status="COMPLETED", assigned_by="scenario", completed_at=now)
            await add(s.InventoryIssueTransactionModel,
                issue_number="ISS-2026-7475C5" if name == "MOTOR" else f"ISS-{name}",
                requisition_id=ar.id, requisition_number=ar.requisition_number, pickup_task_id=pickup.id,
                store_id=elec.id, store_code=elec.store_code, material_code=code, material_name=name.title(),
                quantity=quantity, uom=uom, stock_before=100, stock_after=100-quantity, issued_by="scenario")
            items.append(dict(material_code=code, material_name=name.title(), quantity=quantity, uom=uom))
        if prompt == 10:
            await db.commit()
            return

        fg_store = await add(st.StoreModel, id=FG_ID, store_code="STR-FG-01", store_name="Finished Goods Store",
            store_type="FINISHED_GOODS", warehouse_id="Main Warehouse")
        fg_zone = await add(st.StoreZoneModel, store_id=fg_store.id, zone_code="FG-Z01", zone_name="Finished Goods")
        await add(st.StoreBinModel, store_id=fg_store.id, zone_id=fg_zone.id, bin_code="BIN-FG-001",
            bin_name="Finished Goods Bin", capacity=1000)
        await add(p.FinishedGoodsRequestModel, request_number="FGR-20260924-0001",
            finished_goods_code="PUMP-100", finished_goods_name="PUMP-100", quantity=10,
            required_date=date.today(), requested_by="scenario", warehouse_id="Main Warehouse")
        pick = await add(p.PickTaskModel, task_number="PICK-ASSEMBLY", request_id=mr.id,
            request_number=ar.requisition_number, warehouse_id="Main Warehouse", department="Assembly",
            items=items, status="COMPLETED", created_by="scenario")
        issue = await add(p.MaterialIssueModel, issue_number="MI-ASSEMBLY", pick_task_id=pick.id,
            request_id=mr.id, department="Assembly", items=items, issued_by="scenario", received_by="scenario")
        await add(a.AssemblyOrderModel, order_number="AO-2026-0001", material_request_id=mr.id,
            pick_task_id=pick.id, material_issue_id=issue.id, request_number="FGR-20260924-0001",
            department="Assembly", product_name="PUMP-100", planned_quantity=10, status="READY",
            items=items, assembly_steps=[dict(id=str(uuid.uuid4()), name=f"Step {n}", status="PENDING") for n in range(1, 7)],
            created_by="scenario")
        await db.commit()

    # Later checkpoints replay the actual upstream HTTP workflow in their own DB.
    if prompt >= 12:
        from tests.unit.test_e2e_prompt11_pytest import test_e2e_prompt11_assembly_production_fg_qr_genealogy_putaway
        await test_e2e_prompt11_assembly_production_fg_qr_genealogy_putaway()
    if prompt >= 13:
        from tests.unit.test_e2e_prompt12_pytest import test_e2e_prompt12_dispatch_picking_packing_loading_ready_for_gate_exit
        await test_e2e_prompt12_dispatch_picking_packing_loading_ready_for_gate_exit()
