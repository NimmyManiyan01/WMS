import uuid
import datetime
from decimal import Decimal
from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import String, select, or_, func
from typing import Literal
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.modules.procurement.infrastructure.persistence.models import FinishedGoodsRequestModel, NotificationModel
from app.modules.dispatch.application.commands import (
    CreateDispatchCommand,
    UpdateDispatchDetailsCommand,
    PickItemsCommand,
    PackItemsCommand,
    AllocateDriverCommand,
    AllocateVehicleCommand,
    AssignRouteCommand,
    CreateDriverCommand,
    CreateVehicleCommand,
)
from app.modules.dispatch.application.use_cases import DispatchUseCases
from app.modules.dispatch.infrastructure.persistence.repository_impl import (
    SQLAlchemyDispatchRepository,
    SQLAlchemyDriverRepository,
    SQLAlchemyVehicleRepository,
)
from app.modules.dispatch.infrastructure.persistence.models import DispatchModel, DriverModel, VehicleModel, DispatchGateExceptionModel
from app.modules.dispatch.infrastructure.inventory import lock_dispatch, reserve_inventory, settle_inventory, use_stored_goods
from app.modules.dispatch.infrastructure.api.schemas import (
    DispatchOrderResponse,
    DispatchItemResponse,
    DispatchListResponse,
    DriverResponse,
    VehicleResponse,
)
from app.security.dependencies import get_current_user, CurrentUser

router = APIRouter(tags=["Finished Goods Dispatch"])


class GateExitEvidence(BaseModel):
    vehicle_verified: bool
    driver_verified: bool
    remarks: str | None = Field(default=None, max_length=4000)
    vehicle_photo_base64: str | None = Field(default=None, max_length=2_000_000)


class GateMismatchReport(BaseModel):
    verification_result: Literal["VEHICLE_MISMATCH", "DRIVER_MISMATCH", "BOTH_MISMATCH"]
    mismatch_reason: str = Field(min_length=1, max_length=4000)
    actual_vehicle: str | None = Field(default=None, max_length=64)
    actual_driver: str | None = Field(default=None, max_length=128)


class GateMismatchResolution(BaseModel):
    resolution_action: Literal["UPDATE_MANIFEST", "CONFIRM_CLEARED"]
    resolution_notes: str = Field(min_length=1, max_length=4000)
    new_vehicle_number: str | None = Field(default=None, max_length=64)
    new_driver_name: str | None = Field(default=None, max_length=128)
    new_driver_phone: str | None = Field(default=None, max_length=32)


def _to_dispatch_dto(o, *, driver_name: str | None = None, vehicle_number: str | None = None) -> DispatchOrderResponse:
    items = [
        DispatchItemResponse(
            id=i.id,
            material_code=i.material_code,
            material_name=i.material_name,
            quantity_ordered=i.quantity_ordered,
            quantity_available=i.quantity_available,
            quantity_reserved=i.quantity_reserved,
            quantity_picked=i.quantity_picked,
            quantity_packed=i.quantity_packed,
            quantity_loaded=i.quantity_loaded,
            quantity_pending=i.quantity_pending,
            uom=i.uom,
            batch=i.batch,
            bin=i.bin,
            status=i.status,
        )
        for i in o.items
    ]
    return DispatchOrderResponse(
        id=o.id,
        dispatch_number=o.dispatch_number,
        order_number=o.order_number,
        customer_name=o.customer_name,
        warehouse_id=o.warehouse_id,
        status=o.status.value if hasattr(o.status, "value") else str(o.status),
        items=items,
        driver_id=o.driver_id,
        driver_name=driver_name or o.driver_name,
        vehicle_id=o.vehicle_id,
        vehicle_number=vehicle_number or o.vehicle_number,
        route_code=o.route_code,
        delivery_address=o.delivery_address,
        destination=o.destination,
        scheduled_date=o.scheduled_date,
        expected_delivery_date=o.expected_delivery_date,
        priority=o.priority,
        notes=o.notes,
        current_location=o.current_location,
        distance_travelled_km=o.distance_travelled_km,
        remaining_distance_km=o.remaining_distance_km,
        eta_minutes=o.eta_minutes,
        route_path=o.route_path,
        route_deviation=o.route_deviation,
        driver_status=o.driver_status,
        finished_goods_request_id=o.finished_goods_request_id,
        active_exception=o.active_exception,
        gate_exit=o.gate_exit,
        created_at=o.created_at,
        updated_at=o.updated_at,
    )


def _to_driver_dto(d) -> DriverResponse:
    return DriverResponse(
        id=d.id,
        driver_name=d.driver_name,
        license_number=d.license_number,
        phone=d.phone,
        email=d.email,
        license_type=d.license_type,
        is_active=d.is_active,
        photo_path=d.photo_path,
        address=d.address,
        aadhaar_number=d.aadhaar_number,
        status=d.status.value if hasattr(d.status, "value") else str(d.status),
        rating=d.rating,
        assigned_vehicle_id=d.assigned_vehicle_id,
        created_at=d.created_at,
        updated_at=d.updated_at,
    )


def _to_vehicle_dto(v) -> VehicleResponse:
    return VehicleResponse(
        id=v.id,
        vehicle_number=v.vehicle_number,
        vehicle_type=v.vehicle_type,
        ownership_type=v.ownership_type,
        capacity_tons=v.capacity_tons,
        rc_number=v.rc_number,
        chassis_number=v.chassis_number,
        registration_date=v.registration_date,
        registration_expiry_date=v.registration_expiry_date,
        insurance_expiry=v.insurance_expiry,
        fitness_expiry=v.fitness_expiry,
        permit_expiry=v.permit_expiry,
        puc_expiry=v.puc_expiry,
        rc_book_number=v.rc_book_number,
        insurance_valid=v.insurance_valid,
        fitness_valid=v.fitness_valid,
        permit_valid=v.permit_valid,
        puc_valid=v.puc_valid,
        gps_available=v.gps_available,
        is_active=v.is_active,
        status=v.status.value if hasattr(v.status, "value") else str(v.status),
        current_driver_id=v.current_driver_id,
        created_at=v.created_at,
        updated_at=v.updated_at,
    )


def _get_use_cases(db: AsyncSession) -> DispatchUseCases:
    return DispatchUseCases(
        SQLAlchemyDispatchRepository(db),
        SQLAlchemyDriverRepository(db),
        SQLAlchemyVehicleRepository(db),
    )


async def _dispatch_party_names(db: AsyncSession, orders) -> tuple[dict[str, str], dict[str, str]]:
    driver_ids = {str(order.driver_id) for order in orders if order.driver_id}
    vehicle_ids = {str(order.vehicle_id) for order in orders if order.vehicle_id}
    drivers: dict[str, str] = {}
    vehicles: dict[str, str] = {}
    if driver_ids:
        result = await db.execute(select(DriverModel).where(DriverModel.id.cast(String).in_(driver_ids)))
        drivers = {str(driver.id): driver.driver_name for driver in result.scalars().all()}
    if vehicle_ids:
        result = await db.execute(select(VehicleModel).where(VehicleModel.id.cast(String).in_(vehicle_ids)))
        vehicles = {str(vehicle.id): vehicle.vehicle_number for vehicle in result.scalars().all()}
    return drivers, vehicles


@router.get("/api/dispatches/ready-for-gate-exit", response_model=list[DispatchOrderResponse])
async def get_ready_for_gate_exit(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: str | None = Query(None, alias="status"),
    search: str | None = Query(None),
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    if status_filter and status_filter.upper() != "READY_FOR_GATE_EXIT":
        orders, _ = await uc.list_dispatches(
            status=None if status_filter.upper() == "ALL" else status_filter.upper(),
            skip=0,
            limit=200,
        )
    else:
        orders = await uc.get_ready_for_gate_exit()
    if search:
        needle = search.strip().lower()
        orders = [order for order in orders if any(
            needle in str(value or "").lower()
            for value in (order.dispatch_number, order.order_number, order.customer_name)
        )]
    driver_ids = {str(order.driver_id) for order in orders if order.driver_id}
    vehicle_ids = {str(order.vehicle_id) for order in orders if order.vehicle_id}

    drivers = {}
    if driver_ids:
        result = await db.execute(select(DriverModel).where(DriverModel.id.cast(String).in_(driver_ids)))
        drivers = {str(driver.id): driver.driver_name for driver in result.scalars().all()}

    vehicles = {}
    if vehicle_ids:
        result = await db.execute(select(VehicleModel).where(VehicleModel.id.cast(String).in_(vehicle_ids)))
        vehicles = {str(vehicle.id): vehicle.vehicle_number for vehicle in result.scalars().all()}

    return [
        _to_dispatch_dto(
            order,
            driver_name=drivers.get(str(order.driver_id)) if order.driver_id else None,
            vehicle_number=vehicles.get(str(order.vehicle_id)) if order.vehicle_id else None,
        )
        for order in orders
    ]


@router.get("/api/dispatches/kpis", response_model=dict)
async def get_dispatch_kpis(
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    return await uc.get_kpis()


@router.get("/api/dispatches", response_model=DispatchListResponse)
async def list_dispatches(
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
    status_filter: str | None = Query(None, alias="status"),
    warehouse_id: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    uc = _get_use_cases(db)
    items, total = await uc.list_dispatches(status=status_filter, warehouse_id=warehouse_id, skip=skip, limit=limit)
    drivers, vehicles = await _dispatch_party_names(db, items)
    return DispatchListResponse(
        items=[_to_dispatch_dto(o, driver_name=drivers.get(str(o.driver_id)), vehicle_number=vehicles.get(str(o.vehicle_id))) for o in items],
        total=total,
    )


@router.post("/api/dispatches", response_model=DispatchOrderResponse, status_code=status.HTTP_201_CREATED)
async def create_dispatch(
    cmd: CreateDispatchCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        if cmd.finished_goods_request_id:
            try:
                request_id = uuid.UUID(cmd.finished_goods_request_id)
            except ValueError:
                raise HTTPException(422, "Invalid finished goods request ID")
            source_request = await db.scalar(select(FinishedGoodsRequestModel).where(
                FinishedGoodsRequestModel.id == request_id).with_for_update())
            if source_request is None:
                raise HTTPException(404, "Finished goods request not found")
        else:
            source_request = await db.scalar(select(FinishedGoodsRequestModel).where(
                FinishedGoodsRequestModel.request_number == cmd.order_number
            ).with_for_update())
        for item in cmd.items:
            quantity = Decimal(str(item.quantity_ordered))
            if not quantity.is_finite() or quantity <= 0 or quantity != quantity.quantize(Decimal("0.0001")):
                raise HTTPException(422, "Dispatch requires positive quantities with at most four decimal places")
            if any((item.quantity_reserved, item.quantity_picked, item.quantity_packed, item.quantity_loaded)):
                raise HTTPException(422, "New dispatch progress must start at zero")
            item.quantity_available = 0  # resolved from inventory only when reserved
            item.quantity_pending = item.quantity_ordered

        if source_request and source_request.status != "READY_FOR_DISPATCH":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This finished goods request is not ready for dispatch")
        if source_request:
            active_dispatch = await db.scalar(select(DispatchModel.id).where(
                or_(DispatchModel.order_number == source_request.request_number,
                    DispatchModel.finished_goods_request_id == source_request.id),
                DispatchModel.status != "CANCELLED",
            ).limit(1))
            if active_dispatch:
                raise HTTPException(status_code=409, detail="An active dispatch already exists for this finished goods request")
            expected_code = (source_request.finished_goods_code or source_request.request_number).strip().upper()
            submitted_codes = {str(item.material_code or "").strip().upper() for item in cmd.items}
            submitted_quantity = sum((Decimal(str(item.quantity_ordered)) for item in cmd.items), Decimal("0"))
            if submitted_codes != {expected_code} or submitted_quantity != Decimal(str(source_request.quantity)):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Dispatch items and quantity must match the released finished goods request",
                )
            await use_stored_goods(db, source_request, cmd)
        assigned_driver = None
        assigned_vehicle = None
        for selected_id, model_type, label in ((cmd.driver_id, DriverModel, "Driver"), (cmd.vehicle_id, VehicleModel, "Vehicle")):
            if not selected_id:
                continue
            try:
                party_id = uuid.UUID(selected_id)
            except ValueError:
                raise HTTPException(status_code=400, detail=f"Invalid {label.lower()} ID")
            party = await db.scalar(select(model_type).where(model_type.id == party_id).with_for_update())
            if not party or not party.is_active or str(party.status).upper() != "AVAILABLE":
                raise HTTPException(status_code=409, detail=f"{label} is not active and available")
            if label == "Driver":
                if not party.license_number:
                    raise HTTPException(status_code=400, detail="Driver licence is required")
                assigned_driver = party
            else:
                assigned_vehicle = party
        order = await uc.create_dispatch(cmd)
        # Set transport assignments atomically without advancing the draft's
        # picking/packing lifecycle through the separate allocation endpoints.
        dispatch_model = await db.get(DispatchModel, uuid.UUID(order.id))
        if source_request:
            dispatch_model.finished_goods_request_id = source_request.id
            order.finished_goods_request_id = str(source_request.id)
        if assigned_driver:
            order.driver_id = dispatch_model.driver_id = str(assigned_driver.id)
            assigned_driver.status = "ASSIGNED"
            assigned_driver.assigned_vehicle_id = str(assigned_vehicle.id) if assigned_vehicle else None
        if assigned_vehicle:
            order.vehicle_id = dispatch_model.vehicle_id = str(assigned_vehicle.id)
            assigned_vehicle.status = "ASSIGNED"
        if source_request:
            source_request.status = "DISPATCH_CREATED"
            source_request.updated_at = datetime.datetime.now()
        db.add(NotificationModel(
            id=uuid.uuid4(),
            user_role="DISPATCH",
            title="Dispatch Order Created",
            message=f"New Dispatch Order {order.dispatch_number} created for {order.customer_name} (Order Ref: {order.order_number}).",
            link="/dispatch-orders",
            created_at=datetime.datetime.now(),
        ))
        await db.commit()
        return _to_dispatch_dto(order, driver_name=assigned_driver.driver_name if assigned_driver else None, vehicle_number=assigned_vehicle.vehicle_number if assigned_vehicle else None)
    except HTTPException:
        await db.rollback()
        raise
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/api/dispatches/{dispatch_id}", response_model=DispatchOrderResponse)
async def update_dispatch_details(
    dispatch_id: str,
    cmd: UpdateDispatchDetailsCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: CurrentUser = Depends(get_current_user),
):
    if not set(user.roles or []) & {"DISPATCH", "DISPATCH_MANAGER", "ADMIN", "SUPERUSER"}:
        raise HTTPException(status_code=403, detail="Only Dispatch personnel can edit dispatch details")
    try:
        target_id = uuid.UUID(dispatch_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid dispatch ID")
    model = await db.scalar(select(DispatchModel).where(DispatchModel.id == target_id).with_for_update())
    if not model:
        raise HTTPException(status_code=404, detail="Dispatch order not found")
    if model.status not in {"DRAFT", "CANCELLED"}:
        raise HTTPException(status_code=409, detail="Only draft or cancelled dispatch details can be edited")
    if not cmd.customer_name.strip():
        raise HTTPException(status_code=400, detail="Customer name is required")
    for name, value in cmd.model_dump().items():
        setattr(model, name, value.strip() if isinstance(value, str) else value)
    model.updated_at = datetime.datetime.now(datetime.timezone.utc)
    await db.flush()
    order = await _get_use_cases(db).get_dispatch(dispatch_id)
    response = _to_dispatch_dto(order)
    await db.commit()
    return response


@router.get("/api/v1/dispatch/{dispatch_id}", response_model=DispatchOrderResponse)
@router.get("/api/dispatches/{dispatch_id}", response_model=DispatchOrderResponse)
async def get_dispatch(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    order = await uc.get_dispatch(dispatch_id)
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dispatch order not found")
    drivers, vehicles = await _dispatch_party_names(db, [order])
    return _to_dispatch_dto(order, driver_name=drivers.get(str(order.driver_id)), vehicle_number=vehicles.get(str(order.vehicle_id)))


@router.post("/api/dispatches/{dispatch_id}/reserve-stock", response_model=DispatchOrderResponse)
async def reserve_dispatch_stock(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        locked = await lock_dispatch(db, dispatch_id)
        await reserve_inventory(db, locked)
        order = await uc.reserve_stock(dispatch_id)
        db.add(NotificationModel(
            id=uuid.uuid4(),
            user_role="DISPATCH",
            title="Stock Reserved",
            message=f"Stock reserved successfully for Dispatch Order {order.dispatch_number}.",
            link="/dispatch-orders",
            created_at=datetime.datetime.now(),
        ))
        await db.commit()
        return _to_dispatch_dto(order)
    except HTTPException:
        await db.rollback()
        raise
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/picking", response_model=DispatchOrderResponse)
async def start_dispatch_picking(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.start_picking(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/pick-items", response_model=DispatchOrderResponse)
async def pick_dispatch_items(
    dispatch_id: str,
    cmd: PickItemsCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.pick_items(dispatch_id, cmd)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/pack", response_model=DispatchOrderResponse)
async def start_dispatch_packing(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.start_packing(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/pack-items", response_model=DispatchOrderResponse)
async def pack_dispatch_items(
    dispatch_id: str,
    cmd: PackItemsCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.pack_items(dispatch_id, cmd)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/driver", response_model=DispatchOrderResponse)
async def allocate_dispatch_driver(
    dispatch_id: str,
    cmd: AllocateDriverCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.allocate_driver(dispatch_id, cmd)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/vehicle", response_model=DispatchOrderResponse)
async def allocate_dispatch_vehicle(
    dispatch_id: str,
    cmd: AllocateVehicleCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.allocate_vehicle(dispatch_id, cmd)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/route", response_model=DispatchOrderResponse)
async def assign_dispatch_route(
    dispatch_id: str,
    cmd: AssignRouteCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.assign_route(dispatch_id, cmd)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/loading/start", response_model=DispatchOrderResponse)
async def start_dispatch_loading(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.start_loading(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/loading/verify", response_model=DispatchOrderResponse)
async def verify_dispatch_loading(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.verify_loading(dispatch_id)
        db.add(NotificationModel(
            id=uuid.uuid4(),
            user_role="DISPATCH",
            title="Loading Verified",
            message=f"Loading verified for Dispatch Order {order.dispatch_number}. Ready for Gate Exit.",
            link="/dispatch-loading",
            created_at=datetime.datetime.now(),
        ))
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/verify", response_model=DispatchOrderResponse)
async def verify_dispatch_final(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.verify_final(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/dispatch", response_model=DispatchOrderResponse)
async def dispatch_order(
    dispatch_id: str, db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user), evidence: GateExitEvidence | None = None,
):
    uc = _get_use_cases(db)
    try:
        locked = await lock_dispatch(db, dispatch_id)
        order = await uc.get_dispatch(dispatch_id)
        order.require_status("READY_FOR_GATE_EXIT")
        order.require_complete_loading()
        if evidence and not (evidence.vehicle_verified and evidence.driver_verified):
            raise HTTPException(409, "Both driver and vehicle verification are required")
        driver = await db.get(DriverModel, uuid.UUID(order.driver_id))
        vehicle = await db.get(VehicleModel, uuid.UUID(order.vehicle_id))
        if not driver or not driver.is_active or driver.status != "ASSIGNED" or not vehicle or not vehicle.is_active or vehicle.status != "ASSIGNED" or not all((
            vehicle.insurance_valid, vehicle.fitness_valid, vehicle.permit_valid, vehicle.puc_valid,
        )):
            raise HTTPException(409, "Assigned driver and vehicle must be active and roadworthy")
        await settle_inventory(db, locked, _user, ship=True)
        order = await uc.dispatch_order(dispatch_id)
        locked.gate_exit_details = {
            "dispatch_id": str(locked.id), "security_officer_id": _user.username,
            "vehicle_verified": evidence.vehicle_verified if evidence else None,
            "driver_verified": evidence.driver_verified if evidence else None,
            "remarks": evidence.remarks if evidence else None,
            "vehicle_photo_base64": evidence.vehicle_photo_base64 if evidence else None,
            "status": "DISPATCHED", "exit_completed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
        source_request = await db.scalar(select(FinishedGoodsRequestModel).where(
            or_(FinishedGoodsRequestModel.id == locked.finished_goods_request_id,
                FinishedGoodsRequestModel.request_number == order.order_number)
        ).with_for_update())
        if source_request:
            source_request.status = "DISPATCHED"
            source_request.updated_at = datetime.datetime.now()
        db.add(NotificationModel(id=uuid.uuid4(), user_role="DISPATCH", title="Gate Out Approved",
            message=f"Outbound gate exit authorized for Dispatch Order {order.dispatch_number}.",
            link="/dispatch-gate-out", created_at=datetime.datetime.now()))
        await db.flush()
        result = await uc.get_dispatch(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(result, driver_name=driver.driver_name, vehicle_number=vehicle.vehicle_number)
    except HTTPException:
        await db.rollback()
        raise
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(409, str(exc))


def gate_exception_response(record, order):
    return {"id": str(record.id), "dispatch_id": str(order.id), "dispatch_number": order.dispatch_number,
        **{field: getattr(record, field) for field in (
            "expected_vehicle", "expected_driver", "actual_vehicle", "actual_driver", "verification_result",
            "mismatch_reason", "security_officer_id", "status", "resolution_action", "resolution_notes",
            "resolved_by", "resolved_at", "created_at", "updated_at")}}


@router.post("/api/v1/dispatch/{dispatch_id}/report-mismatch")
async def report_gate_mismatch(dispatch_id: str, payload: GateMismatchReport,
    db: Annotated[AsyncSession, Depends(get_db)], user: CurrentUser = Depends(get_current_user)):
    order = await lock_dispatch(db, dispatch_id)
    if order.status != "READY_FOR_GATE_EXIT":
        raise HTTPException(409, "Mismatch reporting requires READY_FOR_GATE_EXIT")
    if not payload.mismatch_reason.strip():
        raise HTTPException(422, "Mismatch reason is required")
    driver = await db.get(DriverModel, uuid.UUID(order.driver_id)) if order.driver_id else None
    vehicle = await db.get(VehicleModel, uuid.UUID(order.vehicle_id)) if order.vehicle_id else None
    record = DispatchGateExceptionModel(dispatch_id=order.id, expected_vehicle=order.vehicle_number or (vehicle.vehicle_number if vehicle else None),
        expected_driver=order.driver_name or (driver.driver_name if driver else None),
        actual_vehicle=payload.actual_vehicle, actual_driver=payload.actual_driver,
        verification_result=payload.verification_result, mismatch_reason=payload.mismatch_reason.strip(),
        security_officer_id=user.username, status="OPEN")
    db.add(record)
    order.status = "GATE_EXIT_MISMATCH"
    await db.flush()
    result = gate_exception_response(record, order)
    await db.commit()
    return result


@router.post("/api/v1/dispatch/{dispatch_id}/resolve-mismatch")
async def resolve_gate_mismatch(dispatch_id: str, payload: GateMismatchResolution,
    db: Annotated[AsyncSession, Depends(get_db)], user: CurrentUser = Depends(get_current_user)):
    order = await lock_dispatch(db, dispatch_id)
    record = await db.scalar(select(DispatchGateExceptionModel).where(
        DispatchGateExceptionModel.dispatch_id == order.id, DispatchGateExceptionModel.status == "OPEN").with_for_update())
    if order.status != "GATE_EXIT_MISMATCH" or not record:
        raise HTTPException(409, "No active gate mismatch exists for this dispatch")
    if not payload.resolution_notes.strip():
        raise HTTPException(422, "Resolution notes are required")
    old_driver_id, old_vehicle_id = order.driver_id, order.vehicle_id
    if payload.resolution_action == "UPDATE_MANIFEST":
        if payload.new_vehicle_number:
            vehicle = await db.scalar(select(VehicleModel).where(
                func.upper(VehicleModel.vehicle_number) == payload.new_vehicle_number.strip().upper()).with_for_update())
            if not vehicle or not vehicle.is_active or (vehicle.status != "AVAILABLE" and str(vehicle.id) != order.vehicle_id):
                raise HTTPException(409, "Replacement vehicle must be registered, active and available")
            order.vehicle_id, order.vehicle_number = str(vehicle.id), vehicle.vehicle_number
            vehicle.status = "ASSIGNED"
        if payload.new_driver_name:
            drivers = (await db.scalars(select(DriverModel).where(
                DriverModel.driver_name == payload.new_driver_name.strip(), DriverModel.is_active.is_(True)).with_for_update())).all()
            if len(drivers) != 1 or (drivers[0].status != "AVAILABLE" and str(drivers[0].id) != order.driver_id):
                raise HTTPException(409, "Replacement driver must be uniquely registered, active and available")
            order.driver_id, order.driver_name = str(drivers[0].id), drivers[0].driver_name
            drivers[0].status = "ASSIGNED"
            if payload.new_driver_phone:
                drivers[0].phone = payload.new_driver_phone
        # Release replaced transport resources only if no other active shipment
        # references them. Both replacements and releases commit atomically.
        for old_id, new_id, model, field in (
            (old_driver_id, order.driver_id, DriverModel, DispatchModel.driver_id),
            (old_vehicle_id, order.vehicle_id, VehicleModel, DispatchModel.vehicle_id),
        ):
            if old_id and old_id != new_id:
                used = await db.scalar(select(DispatchModel.id).where(field == old_id,
                    DispatchModel.id != order.id, DispatchModel.status.notin_(["CANCELLED", "DELIVERED", "CLOSED"])).limit(1))
                if not used:
                    previous = await db.get(model, uuid.UUID(old_id), with_for_update=True)
                    if previous:
                        previous.status = "AVAILABLE"
    now = datetime.datetime.now(datetime.timezone.utc)
    record.status, record.resolution_action = "RESOLVED", payload.resolution_action
    record.resolution_notes, record.resolved_by = payload.resolution_notes.strip(), user.username
    record.resolved_at = record.updated_at = now
    order.status = "READY_FOR_GATE_EXIT"
    result = gate_exception_response(record, order)
    await db.commit()
    return result


@router.post("/api/dispatches/{dispatch_id}/transit", response_model=DispatchOrderResponse)
async def transit_order(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.transit_order(dispatch_id)
        db.add(NotificationModel(
            id=uuid.uuid4(),
            user_role="DISPATCH",
            title="Shipment In Transit",
            message=f"Shipment {order.dispatch_number} is now In Transit to {order.destination}.",
            link="/dispatch-transit",
            created_at=datetime.datetime.now(),
        ))
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/deliver", response_model=DispatchOrderResponse)
async def deliver_order(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.deliver_order(dispatch_id)
        db.add(NotificationModel(
            id=uuid.uuid4(),
            user_role="DISPATCH",
            title="Delivery Completed",
            message=f"Shipment {order.dispatch_number} delivered to {order.customer_name}.",
            link="/dispatch-transit",
            created_at=datetime.datetime.now(),
        ))
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/close", response_model=DispatchOrderResponse)
async def close_order(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.close_order(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/cancel", response_model=DispatchOrderResponse)
async def cancel_order(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        existing = await uc.get_dispatch(dispatch_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Dispatch order not found")
        existing_status = existing.status.value if hasattr(existing.status, "value") else str(existing.status)
        if existing_status in {"DISPATCHED", "GATE_OUT", "EXIT_COMPLETED", "IN_TRANSIT", "DELIVERED", "CLOSED", "RETURNED"}:
            raise HTTPException(status_code=409, detail="A dispatch that has left the warehouse cannot be cancelled")
        source_request = await db.scalar(select(FinishedGoodsRequestModel).where(
            or_(FinishedGoodsRequestModel.id == (uuid.UUID(existing.finished_goods_request_id) if existing.finished_goods_request_id else None),
                    FinishedGoodsRequestModel.request_number == existing.order_number)
        ).with_for_update())
        locked = await lock_dispatch(db, dispatch_id)
        await settle_inventory(db, locked, _user, ship=False)
        order = await uc.cancel_order(dispatch_id)
        if source_request and source_request.status == "DISPATCH_CREATED":
            other_dispatch = await db.scalar(select(DispatchModel.id).where(
                or_(DispatchModel.order_number == existing.order_number,
                    DispatchModel.finished_goods_request_id == source_request.id),
                DispatchModel.id != uuid.UUID(order.id),
                DispatchModel.status != "CANCELLED",
            ).limit(1))
            if not other_dispatch:
                source_request.status = "READY_FOR_DISPATCH"
                source_request.updated_at = datetime.datetime.now()
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/api/dispatches/{dispatch_id}/return", response_model=DispatchOrderResponse)
async def return_order(
    dispatch_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        order = await uc.return_order(dispatch_id)
        await db.commit()
        return _to_dispatch_dto(order)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("/api/drivers", response_model=list[DriverResponse])
async def list_drivers(
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    drivers = await uc.list_drivers()
    return [_to_driver_dto(d) for d in drivers]


@router.post("/api/drivers", response_model=DriverResponse, status_code=status.HTTP_201_CREATED)
async def create_driver(
    cmd: CreateDriverCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        driver = await uc.create_driver(cmd)
        await db.commit()
        return _to_driver_dto(driver)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.put("/api/drivers/{driver_id}", response_model=DriverResponse)
async def update_driver(
    driver_id: str,
    cmd: CreateDriverCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        driver = await uc.update_driver(driver_id, cmd)
        await db.commit()
        return _to_driver_dto(driver)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.delete("/api/drivers/{driver_id}")
async def delete_driver(
    driver_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        await uc.delete_driver(driver_id)
        await db.commit()
        return {"status": "success", "message": f"Driver {driver_id} deleted"}
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("/api/vehicles", response_model=list[VehicleResponse])
async def list_vehicles(
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    vehicles = await uc.list_vehicles()
    return [_to_vehicle_dto(v) for v in vehicles]


@router.post("/api/vehicles", response_model=VehicleResponse, status_code=status.HTTP_201_CREATED)
async def create_vehicle(
    cmd: CreateVehicleCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        vehicle = await uc.create_vehicle(cmd)
        await db.commit()
        return _to_vehicle_dto(vehicle)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.put("/api/vehicles/{vehicle_id}", response_model=VehicleResponse)
async def update_vehicle(
    vehicle_id: str,
    cmd: CreateVehicleCommand,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        vehicle = await uc.update_vehicle(vehicle_id, cmd)
        await db.commit()
        return _to_vehicle_dto(vehicle)
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.delete("/api/vehicles/{vehicle_id}")
async def delete_vehicle(
    vehicle_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    _user: CurrentUser = Depends(get_current_user),
):
    uc = _get_use_cases(db)
    try:
        await uc.delete_vehicle(vehicle_id)
        await db.commit()
        return {"status": "success", "message": f"Vehicle {vehicle_id} deleted"}
    except ValueError as e:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

