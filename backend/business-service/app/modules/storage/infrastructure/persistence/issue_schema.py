"""Preserve legacy warehouse history while enabling current store issue writes."""
from sqlalchemy import inspect, text


async def ensure_issue_store_schema(connection):
    def describe(sync):
        inspector = inspect(sync)
        table = "inventory_issue_transaction"
        if not inspector.has_table(table):
            return None
        return inspector.get_columns(table), inspector.get_foreign_keys(table)

    schema = await connection.run_sync(describe)
    if schema is None:
        return
    columns, foreign_keys = schema
    names = {column["name"] for column in columns}
    for name, sql_type in (("store_id", "UUID"), ("store_code", "VARCHAR(64)")):
        if name not in names:
            await connection.execute(text(f"ALTER TABLE inventory_issue_transaction ADD COLUMN {name} {sql_type}"))
    # Warehouse references describe a different hierarchy; do not copy these IDs
    # into store_id or rewrite historical rows.
    for column in columns:
        if column["name"] in {"warehouse_ref_id", "warehouse_code"} and not column["nullable"]:
            await connection.execute(text(f"ALTER TABLE inventory_issue_transaction ALTER COLUMN {column['name']} DROP NOT NULL"))
    valid_store_fk = False
    valid_zone_fk = False
    for fk in foreign_keys:
        constrained = fk["constrained_columns"]
        if constrained == ["store_id"] and fk["referred_table"] == "store":
            valid_store_fk = True
        if constrained == ["zone_id"]:
            if fk["referred_table"] == "store_zone":
                valid_zone_fk = True
            else:
                quoted = connection.dialect.identifier_preparer.quote(fk["name"])
                await connection.execute(text(f"ALTER TABLE inventory_issue_transaction DROP CONSTRAINT {quoted}"))
    if not valid_store_fk:
        await connection.execute(text("ALTER TABLE inventory_issue_transaction ADD CONSTRAINT issue_current_store_fk FOREIGN KEY (store_id) REFERENCES store(id) ON DELETE RESTRICT NOT VALID"))
    if not valid_zone_fk:
        await connection.execute(text("ALTER TABLE inventory_issue_transaction ADD CONSTRAINT issue_current_zone_fk FOREIGN KEY (zone_id) REFERENCES store_zone(id) ON DELETE SET NULL NOT VALID"))


async def ensure_requisition_store_schema(connection):
    await ensure_pickup_store_schema(connection)
    def describe(sync):
        inspector = inspect(sync)
        if not inspector.has_table("assembly_requisition"):
            return None
        return inspector.get_foreign_keys("assembly_requisition")
    foreign_keys = await connection.run_sync(describe)
    if foreign_keys is None:
        return
    valid = False
    for fk in foreign_keys:
        if fk["constrained_columns"] != ["assigned_store_id"]:
            continue
        if fk["referred_table"] == "store":
            valid = True
        else:
            quoted = connection.dialect.identifier_preparer.quote(fk["name"])
            await connection.execute(text(f"ALTER TABLE assembly_requisition DROP CONSTRAINT {quoted}"))
    if not valid:
        await connection.execute(text("ALTER TABLE assembly_requisition ADD CONSTRAINT requisition_current_store_fk FOREIGN KEY (assigned_store_id) REFERENCES store(id) ON DELETE SET NULL NOT VALID"))


async def ensure_pickup_store_schema(connection):
    def describe(sync):
        inspector = inspect(sync)
        if not inspector.has_table("pickup_task"):
            return None
        return inspector.get_foreign_keys("pickup_task")
    foreign_keys = await connection.run_sync(describe)
    if foreign_keys is None:
        return
    for column, target, on_delete in (("store_id", "store", "RESTRICT"), ("suggested_zone_id", "store_zone", "SET NULL"), ("picked_zone_id", "store_zone", "SET NULL")):
        valid = False
        for fk in foreign_keys:
            if fk["constrained_columns"] != [column]:
                continue
            if fk["referred_table"] == target:
                valid = True
            else:
                quoted = connection.dialect.identifier_preparer.quote(fk["name"])
                await connection.execute(text(f"ALTER TABLE pickup_task DROP CONSTRAINT {quoted}"))
        if not valid:
            await connection.execute(text(f"ALTER TABLE pickup_task ADD CONSTRAINT pickup_current_{column}_fk FOREIGN KEY ({column}) REFERENCES {target}(id) ON DELETE {on_delete} NOT VALID"))
