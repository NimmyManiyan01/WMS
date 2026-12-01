"""Ensure new dispatches start with all security checks unverified."""
from sqlalchemy import inspect, text


async def ensure_dispatch_gate_defaults(connection):
    columns = await connection.run_sync(lambda sync: inspect(sync).get_columns("dispatch_order") if inspect(sync).has_table("dispatch_order") else [])
    names = {column["name"] for column in columns}
    if not columns:
        return
    for name, length in (("driver_name", 128), ("vehicle_number", 64)):
        await connection.execute(text(f"ALTER TABLE dispatch_order ADD COLUMN IF NOT EXISTS {name} VARCHAR({length})"))
    for name in ("gate_exit_vehicle_verified", "gate_exit_driver_verified", "gate_exit_loaded_goods_verified"):
        if name in names:
            await connection.execute(text(f"ALTER TABLE dispatch_order ALTER COLUMN {name} SET DEFAULT false"))
