"""Apply the non-destructive store issue schema compatibility repair."""
import asyncio
from app.database.session import engine
from app.modules.storage.infrastructure.persistence.issue_schema import ensure_issue_store_schema, ensure_requisition_store_schema


async def main():
    async with engine.begin() as connection:
        await ensure_issue_store_schema(connection)
        await ensure_requisition_store_schema(connection)
    await engine.dispose()
    print("Store issue schema repair committed; no rows deleted or rewritten.")


if __name__ == "__main__":
    asyncio.run(main())
