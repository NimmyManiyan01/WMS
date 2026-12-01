"""Run dispatch creation against a real request inside an outer rollback."""
import asyncio
import sys
import uuid
from datetime import datetime, timezone
from sqlalchemy import select, inspect
from sqlalchemy.ext.asyncio import AsyncSession
import app.main
from app.database.session import engine
from app.modules.procurement.infrastructure.persistence.models import FinishedGoodsRequestModel
from app.modules.dispatch.application.commands import CreateDispatchCommand, DispatchItemDTO, UpdateDispatchDetailsCommand
from app.modules.dispatch.infrastructure.api.router import create_dispatch, update_dispatch_details, cancel_order
from app.modules.dispatch.infrastructure.persistence.models import DispatchModel, DriverModel, VehicleModel
from app.security.dependencies import CurrentUser


async def main(request_id):
    async with engine.connect() as connection:
        transaction = await connection.begin()
        try:
            def inspect_defaults(sync):
                for column in inspect(sync).get_columns("dispatch_order"):
                    if not column["nullable"] and column.get("default") is None:
                        print("Required DB column without server default:", column["name"], str(column["type"]), flush=True)
            await connection.run_sync(inspect_defaults)
            async with AsyncSession(bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint") as session:
                request = await session.get(FinishedGoodsRequestModel, uuid.UUID(request_id))
                if not request:
                    raise RuntimeError("Source request not found")
                print("Source request:", request.request_number, request.status, flush=True)
                driver = await session.scalar(select(DriverModel).where(DriverModel.status == "AVAILABLE", DriverModel.is_active.is_(True), DriverModel.license_number.isnot(None)).limit(1))
                vehicle = await session.scalar(select(VehicleModel).where(VehicleModel.status == "AVAILABLE", VehicleModel.is_active.is_(True)).limit(1))
                command = CreateDispatchCommand(
                    driver_name="  Diagnostic Driver  ",
                    vehicle_number="  ka00test1234  ",
                    order_number=request.request_number if request.status == "READY_FOR_DISPATCH" else f"CHECK-{uuid.uuid4().hex[:12]}",
                    customer_name=request.finished_goods_name,
                    warehouse_id=request.warehouse_id or "MAIN",
                    dispatch_number=f"CHECK-{uuid.uuid4().hex[:12]}",
                    scheduled_date=datetime.now(timezone.utc),
                    expected_delivery_date=datetime.combine(request.required_date, datetime.min.time(), timezone.utc) if request.required_date else None,
                    items=[DispatchItemDTO(material_code=request.finished_goods_code or request.request_number, material_name=request.finished_goods_name, quantity_ordered=float(request.quantity), quantity_available=float(request.quantity), quantity_reserved=float(request.quantity), quantity_pending=float(request.quantity), uom=request.uom or "PCS")],
                )
                response = await create_dispatch(command, session, CurrentUser("diagnostic", "diagnostic", ["DISPATCH"], [], {}))
                print("Dispatch creation and response: PASS", response.dispatch_number, flush=True)
                assert response.status == "DRAFT"
                assert response.driver_id is None and response.vehicle_id is None
                assert response.driver_name == "Diagnostic Driver" and response.vehicle_number == "KA00TEST1234"
                persisted = await session.get(DispatchModel, uuid.UUID(response.id))
                assert persisted.driver_name == response.driver_name and persisted.vehicle_number == response.vehicle_number
                print("Direct driver/vehicle details persisted without master IDs: PASS", flush=True)
                edited = await update_dispatch_details(response.id, UpdateDispatchDetailsCommand(customer_name=response.customer_name, destination="Diagnostic destination", priority="High"), session, CurrentUser("diagnostic", "diagnostic", ["DISPATCH"], [], {}))
                assert edited.destination == "Diagnostic destination" and edited.priority == "High"
                assert edited.status == response.status and [i.model_dump() for i in edited.items] == [i.model_dump() for i in response.items]
                assert edited.driver_name == response.driver_name and edited.vehicle_number == response.vehicle_number
                print("Draft metadata edit preserves status and items: PASS", flush=True)
                await cancel_order(response.id, session, CurrentUser("diagnostic", "diagnostic", ["DISPATCH"], [], {}))
                if command.order_number == request.request_number:
                    await session.refresh(request)
                    assert request.status == "READY_FOR_DISPATCH"
                    replacement = await create_dispatch(command.model_copy(update={"dispatch_number": f"CHECK-{uuid.uuid4().hex[:12]}", "driver_id": None, "vehicle_id": None}), session, CurrentUser("diagnostic", "diagnostic", ["DISPATCH"], [], {}))
                    assert replacement.id != response.id
                    print("Cancel restores source request and permits replacement dispatch: PASS", flush=True)
                edited = await update_dispatch_details(response.id, UpdateDispatchDetailsCommand(customer_name=response.customer_name, destination="Updated cancelled details", priority="Normal"), session, CurrentUser("diagnostic", "diagnostic", ["DISPATCH"], [], {}))
                assert edited.status == "CANCELLED" and edited.destination == "Updated cancelled details"
                print("Cancelled metadata edit does not reactivate order: PASS", flush=True)
        finally:
            await transaction.rollback()
            print("Outer transaction rolled back; no dispatch or notification persisted.", flush=True)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
