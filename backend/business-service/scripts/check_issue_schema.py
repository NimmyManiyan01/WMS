"""Read-only inspection of the issue transaction schema."""
import asyncio
from sqlalchemy import inspect, text
from app.database.session import engine


async def main():
    async with engine.connect() as connection:
        def inspect_schema(sync):
            inspector = inspect(sync)
            name = "inventory_issue_transaction"
            if not inspector.has_table(name):
                print("Issue transaction table: MISSING")
                return
            print("Issue transaction columns:", ", ".join(c["name"] for c in inspector.get_columns(name)))
            print("Foreign keys:", inspector.get_foreign_keys(name))
        print("Issue transaction rows:", (await connection.execute(text("SELECT count(*) FROM inventory_issue_transaction"))).scalar_one())
        await connection.run_sync(inspect_schema)
        try:
            await connection.execute(text("SELECT requisition_id, requisition_number, pickup_task_id, store_id, store_code, zone_id, zone_code, material_code, material_name, quantity, uom, recipient_department, stock_before, stock_after, issued_by, issued_at FROM inventory_issue_transaction LIMIT 1"))
            print("Issue transaction query: PASS")
        except Exception as error:
            print(type(error).__name__, str(error))
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
