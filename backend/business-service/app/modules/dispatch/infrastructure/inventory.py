"""Transactional FG reservations. Callers own commit/rollback; no live DB setup."""
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
import uuid

from fastapi import HTTPException
from sqlalchemy import select, or_, func, String
from sqlalchemy.orm import selectinload
from app.modules.dispatch.infrastructure.persistence.models import DispatchModel, DispatchStockAllocationModel
from app.modules.procurement.infrastructure.persistence.models import MaterialStockModel
from app.modules.storage.infrastructure.persistence.models import InventoryLocationBalanceModel, StorageLocationModel, InventoryMovementHistoryModel
from app.modules.store.infrastructure.persistence.models import StoreModel, StoreBinModel


def fg_store_filter():
    return (StoreModel.status == "ACTIVE") & or_(
        func.upper(StoreModel.store_type) == "FINISHED_GOODS",
        func.upper(StoreModel.store_name) == "FINISHED GOODS STORE",
    )


async def lock_dispatch(db, identifier):
    order = await db.scalar(select(DispatchModel).options(selectinload(DispatchModel.items)).where(
        (DispatchModel.id.cast(String) == str(identifier)) |
        (DispatchModel.dispatch_number == str(identifier))
    ).with_for_update())
    if not order:
        raise HTTPException(404, "Dispatch order not found")
    return order


def location_query(order, item):
    query = (select(InventoryLocationBalanceModel, StorageLocationModel, StoreModel)
        .join(StorageLocationModel, StorageLocationModel.id == InventoryLocationBalanceModel.storage_location_id)
        .join(StoreModel, StoreModel.id == StorageLocationModel.store_id)
        .where(fg_store_filter(), StorageLocationModel.active.is_(True), InventoryLocationBalanceModel.material_code == item.material_code))
    # Older clients submit either the warehouse identifier or the FG store code.
    query = query.where(or_(func.upper(StoreModel.warehouse_id) == order.warehouse_id.upper(),
                            func.upper(StoreModel.store_code) == order.warehouse_id.upper()))
    if item.bin:
        query = query.where(or_(func.upper(StorageLocationModel.bin) == item.bin.upper(),
                               func.upper(StorageLocationModel.location_code) == item.bin.upper()))
    return query.order_by(InventoryLocationBalanceModel.id)


async def use_stored_goods(db, request, cmd):
    """Point a released request's dispatch lines at the stock Assembly stored for it.

    Requests carry the product as Procurement typed it ("LAPTOP" in "MAIN"); stock
    carries the finished-goods code and the store's warehouse ("FG-LAPTOP" in "WH-01").
    Lines are left alone when nothing suitable is stored, so reserving reports that.
    """
    from app.modules.assembly.infrastructure.api.router import finished_good_code
    from app.modules.assembly.infrastructure.persistence.models import AssemblyFinishedGoodsModel, AssemblyOrderModel

    requested = (request.finished_goods_code or request.request_number).strip().upper()
    made = (await db.scalars(select(AssemblyFinishedGoodsModel.product_code)
        .join(AssemblyOrderModel, AssemblyOrderModel.id == AssemblyFinishedGoodsModel.assembly_order_id)
        .where(AssemblyOrderModel.request_number == request.request_number))).all()
    codes = {requested, *(code.upper() for code in made)}
    if not made:
        codes.add(finished_good_code(request.finished_goods_name))
    rows = (await db.execute(select(InventoryLocationBalanceModel, StorageLocationModel, StoreModel)
        .join(StorageLocationModel, StorageLocationModel.id == InventoryLocationBalanceModel.storage_location_id)
        .join(StoreModel, StoreModel.id == StorageLocationModel.store_id)
        .where(fg_store_filter(), StorageLocationModel.active.is_(True),
               func.upper(InventoryLocationBalanceModel.material_code).in_(codes),
               InventoryLocationBalanceModel.available_quantity > 0)
        .order_by(InventoryLocationBalanceModel.id))).all()
    totals = defaultdict(Decimal)
    for balance, _, store in rows:
        totals[(balance.material_code, store.warehouse_id)] += balance.available_quantity
    enough = [key for key, total in totals.items() if total >= request.quantity]
    if not enough:
        return
    # Keep what the user chose when it already holds the goods.
    chosen = cmd.warehouse_id.strip().upper()
    code, warehouse = min(enough, key=lambda key: (key[1].upper() != chosen, key[0].upper() != requested, key))
    bins = [(location.bin, balance.available_quantity) for balance, location, store in rows
            if (balance.material_code, store.warehouse_id) == (code, warehouse)]
    cmd.warehouse_id = warehouse
    for item in cmd.items:
        item.material_code = code
        # Name the bin only when it can supply every line; otherwise any bin may be used.
        item.bin = next((name for name, free in bins if free >= request.quantity), None)


async def stock_for_store(db, code, store):
    stocks = (await db.scalars(select(MaterialStockModel).where(
        MaterialStockModel.material_code == code,
        func.upper(MaterialStockModel.warehouse_id) == store.warehouse_id.upper(),
    ).order_by(MaterialStockModel.id).with_for_update())).all()
    if len(stocks) != 1:
        raise HTTPException(409, f"Authoritative stock is missing or ambiguous for {code}")
    return stocks[0]


async def reserve_inventory(db, order):
    if order.status != "DRAFT":
        raise HTTPException(409, "Only a draft dispatch may reserve stock; repeated reservation is forbidden")
    if not order.items:
        raise HTTPException(409, "Dispatch requires at least one material line")
    if await db.scalar(select(DispatchStockAllocationModel.id).where(DispatchStockAllocationModel.dispatch_id == order.id).limit(1)):
        raise HTTPException(409, "This dispatch already has inventory allocations")
    plans, master_free, balance_free = [], {}, {}
    # Stable lock ordering prevents two multi-material reservations deadlocking.
    for item in sorted(order.items, key=lambda row: (row.material_code, str(row.id))):
        quantity = Decimal(str(item.quantity_ordered))
        if not quantity.is_finite() or quantity <= 0 or quantity != quantity.quantize(Decimal("0.0001")):
            raise HTTPException(422, "Dispatch quantities must be positive with at most four decimal places")
        # Lock the shared master first: it serializes all dispatches for this
        # material, even if they select different bins in the same warehouse.
        rows = (await db.execute(location_query(order, item))).all()
        if not rows:
            raise HTTPException(409, f"No stored FG stock exists for {item.material_code}")
        store = rows[0][2]
        stock = await stock_for_store(db, item.material_code, store)
        rows = (await db.execute(location_query(order, item).with_for_update(of=InventoryLocationBalanceModel)
                                 .execution_options(populate_existing=True))).all()
        free = master_free.setdefault(stock.id, min(stock.available, stock.on_hand - stock.allocated))
        if free < quantity:
            raise HTTPException(409, f"Insufficient actual available stock for {item.material_code}")
        needed = quantity
        for balance, location, candidate_store in rows:
            # Do not mix warehouse masters when an installation uses store codes.
            if candidate_store.warehouse_id.upper() != store.warehouse_id.upper() or balance.uom != item.uom:
                continue
            available = balance_free.setdefault(balance.id, min(balance.available_quantity, balance.quantity))
            take = min(max(Decimal(0), available), needed)
            if take > 0:
                plans.append((item, stock, balance, take))
                balance_free[balance.id] -= take
                needed -= take
            if needed == 0:
                break
        if needed:
            raise HTTPException(409, f"Insufficient available FG bin stock for {item.material_code}")
        master_free[stock.id] -= quantity
        # Domain workflow receives a DB-derived snapshot, never the client's claim.
        item.quantity_available = free
    for item, stock, balance, quantity in plans:
        stock.available -= quantity
        stock.allocated += quantity
        balance.available_quantity -= quantity
        stock.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
        balance.updated_at = datetime.now(timezone.utc)
        db.add(DispatchStockAllocationModel(dispatch_id=order.id, dispatch_item_id=item.id,
            balance_id=balance.id, quantity=quantity, status="RESERVED"))
    await db.flush()


async def settle_inventory(db, order, user, *, ship):
    allocations = (await db.scalars(select(DispatchStockAllocationModel).where(
        DispatchStockAllocationModel.dispatch_id == order.id,
        DispatchStockAllocationModel.status == "RESERVED",
    ).order_by(DispatchStockAllocationModel.id).with_for_update())).all()
    totals = defaultdict(Decimal)
    for allocation in allocations:
        totals[allocation.dispatch_item_id] += allocation.quantity
    if ship and (not allocations or any(totals[item.id] != item.quantity_ordered for item in order.items)):
        raise HTTPException(409, "Gate exit requires complete, active database inventory reservations")
    now = datetime.now(timezone.utc)
    for item in sorted(order.items, key=lambda row: (row.material_code, str(row.id))):
        for allocation in [row for row in allocations if row.dispatch_item_id == item.id]:
            balance = await db.get(InventoryLocationBalanceModel, allocation.balance_id)
            location = await db.get(StorageLocationModel, balance.storage_location_id)
            store = await db.get(StoreModel, location.store_id)
            stock = await stock_for_store(db, item.material_code, store)
            await db.refresh(balance, with_for_update=True)
            quantity = allocation.quantity
            if stock.allocated < quantity or (ship and (stock.on_hand < quantity or balance.quantity < quantity)):
                raise HTTPException(409, "Reserved inventory no longer matches physical stock")
            before = stock.on_hand
            stock.allocated -= quantity
            if ship:
                await db.refresh(location, with_for_update=True)
                location.occupied_quantity = max(Decimal(0), location.occupied_quantity - quantity)
                if location.bin_id:
                    bin_row = await db.get(StoreBinModel, location.bin_id, with_for_update=True)
                    if bin_row:
                        bin_row.occupied_quantity = max(Decimal(0), bin_row.occupied_quantity - quantity)
                stock.on_hand -= quantity
                balance.quantity -= quantity
                db.add(InventoryMovementHistoryModel(movement_type="DISPATCH", material_code=item.material_code,
                    material_name=item.material_name, material_qr=None, batch_lot=item.batch,
                    from_location=location.location_code, to_location=order.destination or order.customer_name,
                    quantity=quantity, uom=item.uom, stock_before=before, stock_after=stock.on_hand,
                    performed_by=user.username, user_role=",".join(user.roles), warehouse_id=store.warehouse_id,
                    store_id=store.id, store_code=store.store_code, reference_document=order.dispatch_number,
                    remarks="Gate Security approved outbound dispatch", performed_at=now))
            else:
                stock.available += quantity
                balance.available_quantity += quantity
            stock.updated_at = now.replace(tzinfo=None)
            balance.updated_at = now
            allocation.status = "SHIPPED" if ship else "RELEASED"
            await db.flush()
    await db.flush()
