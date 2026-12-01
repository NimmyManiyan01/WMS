"""Restore a request only when all its existing dispatches are cancelled."""
import asyncio
import sys
import uuid
from datetime import datetime
from sqlalchemy import select
import app.main
from app.database.session import AsyncSessionFactory, engine
from app.modules.procurement.infrastructure.persistence.models import FinishedGoodsRequestModel
from app.modules.dispatch.infrastructure.persistence.models import DispatchModel


async def main(request_id):
    async with AsyncSessionFactory() as session:
        async with session.begin():
            request = await session.scalar(select(FinishedGoodsRequestModel).where(FinishedGoodsRequestModel.id == uuid.UUID(request_id)).with_for_update())
            if not request:
                raise RuntimeError("Request not found")
            orders = (await session.execute(select(DispatchModel).where(DispatchModel.order_number == request.request_number))).scalars().all()
            if request.status == "DISPATCH_CREATED" and orders and all(order.status == "CANCELLED" for order in orders):
                request.status = "READY_FOR_DISPATCH"
                request.updated_at = datetime.now()
                print(f"{request.request_number}: READY_FOR_DISPATCH; {len(orders)} cancelled dispatch records preserved")
            else:
                print(f"No repair needed or active dispatch exists; request status={request.status}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
