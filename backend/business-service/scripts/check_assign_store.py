"""Exercise assign-store inside a transaction that is always rolled back."""
import asyncio
import sys
import traceback
from types import SimpleNamespace

import app.main  # Register ORM relationships.
from app.database.session import AsyncSessionFactory, engine
from app.modules.storage.infrastructure.api.assembly_requisition_router import (
    AssignStoreToRequisitionRequest, assign_store_to_assembly_requisition,
)
from app.security.dependencies import CurrentUser


async def main(requisition_id):
    async with AsyncSessionFactory() as session:
        try:
            result = await assign_store_to_assembly_requisition(
                requisition_id, AssignStoreToRequisitionRequest(),
                SimpleNamespace(session=session, commit=session.flush),
                CurrentUser("diagnostic", "diagnostic", ["WAREHOUSE"], [], {}),
            )
            print("Assign-store validation:", result)
        except Exception as error:
            print(type(error).__name__, str(error))
            raise
        finally:
            await session.rollback()
            print("Diagnostic transaction rolled back; no assignments or notifications persisted.")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
