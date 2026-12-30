"""Move the schema changes that used to run at API startup into one migration.

Revision ID: 20261230_startup_schema
Revises: 20261223_staff_supplier_link

Every statement is idempotent. Production databases that already started an
earlier release have most of these changes. No business rows are deleted or
rewritten: columns are added, three NOT NULL rules are relaxed, and foreign keys
that point at retired tables are replaced with NOT VALID ones, which leaves
historical rows unchecked and untouched. The only rows written are missing
default finished-goods units.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261230_startup_schema"
down_revision = "20261223_staff_supplier_link"
branch_labels = None
depends_on = None


def _has_table(table):
    return sa.inspect(op.get_bind()).has_table(table)


def _columns(table):
    return {column["name"]: column for column in sa.inspect(op.get_bind()).get_columns(table)}


def _point_foreign_key(table, column, target, name, ondelete):
    """Make a column reference the current table without checking old rows."""
    valid = False
    for fk in sa.inspect(op.get_bind()).get_foreign_keys(table):
        if fk["constrained_columns"] != [column]:
            continue
        if fk["referred_table"] == target:
            valid = True
        else:
            op.drop_constraint(fk["name"], table, type_="foreignkey")
    if not valid:
        op.create_foreign_key(name, table, target, [column], ["id"], ondelete=ondelete, postgresql_not_valid=True)


def _dispatch_gate_defaults():
    if not _has_table("dispatch_order"):
        return
    names = _columns("dispatch_order")
    for name, length in (("driver_name", 128), ("vehicle_number", 64)):
        if name not in names:
            op.add_column("dispatch_order", sa.Column(name, sa.String(length)))
    for name in ("gate_exit_vehicle_verified", "gate_exit_driver_verified", "gate_exit_loaded_goods_verified"):
        if name in names:
            op.alter_column("dispatch_order", name, server_default=sa.false())


def _current_store_references():
    table = "inventory_issue_transaction"
    if _has_table(table):
        columns = _columns(table)
        for name, type_ in (("store_id", sa.Uuid()), ("store_code", sa.String(64))):
            if name not in columns:
                op.add_column(table, sa.Column(name, type_))
        # Warehouse IDs belong to a different hierarchy, so they are never copied into store_id.
        for name in ("warehouse_ref_id", "warehouse_code"):
            if name in columns and not columns[name]["nullable"]:
                op.alter_column(table, name, nullable=True)
        # An existing store_id reference to another table is kept, as before.
        if not any(fk["constrained_columns"] == ["store_id"] and fk["referred_table"] == "store"
                   for fk in sa.inspect(op.get_bind()).get_foreign_keys(table)):
            op.create_foreign_key("issue_current_store_fk", table, "store", ["store_id"], ["id"],
                                  ondelete="RESTRICT", postgresql_not_valid=True)
        _point_foreign_key(table, "zone_id", "store_zone", "issue_current_zone_fk", "SET NULL")
    if _has_table("pickup_task"):
        for column, target, ondelete in (("store_id", "store", "RESTRICT"),
                                         ("suggested_zone_id", "store_zone", "SET NULL"),
                                         ("picked_zone_id", "store_zone", "SET NULL")):
            _point_foreign_key("pickup_task", column, target, f"pickup_current_{column}_fk", ondelete)
    if _has_table("assembly_requisition"):
        _point_foreign_key("assembly_requisition", "assigned_store_id", "store",
                           "requisition_current_store_fk", "SET NULL")


def _notification_dispatch_and_units():
    # Notification ownership fields were added after some local DBs'
    # recorded Alembic revision. Both the notification list query and
    # FGR creation depend on these fields, so reconcile them additively
    # before serving requests on those databases.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS notification "
        "ADD COLUMN IF NOT EXISTS recipient_supplier_id UUID"
    ))
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS notification "
        "ADD COLUMN IF NOT EXISTS recipient_store_id UUID"
    ))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_notification_recipient_supplier_id "
        "ON notification (recipient_supplier_id)"
    ))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_notification_recipient_store_id "
        "ON notification (recipient_store_id)"
    ))
    # Normally added by 20261213; repeated for databases stamped without running it.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS dispatch_order "
        "ADD COLUMN IF NOT EXISTS finished_goods_request_id UUID"
    ))
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS dispatch_order "
        "ADD COLUMN IF NOT EXISTS gate_exit_details JSON, "
        "ADD COLUMN IF NOT EXISTS telemetry_recorded_at TIMESTAMP WITH TIME ZONE"
    ))
    # A new dispatch has no trip yet, so these stay empty until it leaves.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS dispatch_order "
        "ALTER COLUMN distance_travelled_km DROP NOT NULL, "
        "ALTER COLUMN remaining_distance_km DROP NOT NULL, "
        "ALTER COLUMN eta_minutes DROP NOT NULL"
    ))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_dispatch_order_finished_goods_request_id "
        "ON dispatch_order (finished_goods_request_id)"
    ))
    op.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS dispatch_stock_allocation (
            id UUID PRIMARY KEY,
            dispatch_id UUID NOT NULL REFERENCES dispatch_order(id) ON DELETE RESTRICT,
            dispatch_item_id UUID NOT NULL REFERENCES dispatch_item(id) ON DELETE RESTRICT,
            balance_id UUID NOT NULL REFERENCES inventory_location_balance(id) ON DELETE RESTRICT,
            quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
            status VARCHAR(16) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_dispatch_item_balance UNIQUE (dispatch_item_id, balance_id)
        )
    """))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_dispatch_stock_allocation_dispatch_id "
        "ON dispatch_stock_allocation (dispatch_id)"
    ))
    op.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS finished_goods_uom_option (
            id UUID PRIMARY KEY,
            code VARCHAR(32) NOT NULL,
            normalized_code VARCHAR(32) NOT NULL,
            created_by VARCHAR(128) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_finished_goods_uom_normalized_code UNIQUE (normalized_code)
        )
    """))
    op.execute(sa.text(
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_finished_goods_uom_option_normalized_code "
        "ON finished_goods_uom_option (normalized_code)"
    ))
    op.execute(sa.text("""
        INSERT INTO finished_goods_uom_option
            (id, code, normalized_code, created_by, created_at)
        SELECT gen_random_uuid(), defaults.code, defaults.code, 'SYSTEM', CURRENT_TIMESTAMP
        FROM (VALUES ('PCS'), ('KG'), ('MTR'), ('LTR'), ('BOX'), ('SET'), ('TON'), ('PACK'))
            AS defaults(code)
        ON CONFLICT (normalized_code) DO NOTHING
    """))


def _store_and_inventory_references():
    store_manager_columns = [
        ("role", "VARCHAR(64) NOT NULL DEFAULT 'Store Manager'"),
        ("applications", "JSON NOT NULL DEFAULT '[\"WMS\"]'::json"),
        ("shift_name", "VARCHAR(64) DEFAULT 'GENERAL'"),
        ("assembly_unit_code", "VARCHAR(64)"),
        ("page_permissions", "JSON NOT NULL DEFAULT '{}'::json"),
        ("supplier_id", "UUID REFERENCES supplier(id) ON DELETE RESTRICT"),
        ("account_source", "VARCHAR(32) NOT NULL DEFAULT 'WAREHOUSE'"),
        ("auth_token_hash", "VARCHAR(128)"),
        ("last_login", "TIMESTAMP WITH TIME ZONE"),
    ]
    for column_name, column_type in store_manager_columns:
        op.execute(
            sa.text(
                "ALTER TABLE IF EXISTS store_manager_user "
                f"ADD COLUMN IF NOT EXISTS {column_name} {column_type}"
            )
        )
    # Global staff accounts are created before a store is assigned.
    # Older local schemas may still have this column marked NOT NULL.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS store_manager_user ALTER COLUMN store_id DROP NOT NULL"
    ))
    op.execute(sa.text("""
        CREATE TABLE IF NOT EXISTS admin_audit_log (
            id UUID PRIMARY KEY,
            actor VARCHAR(128) NOT NULL,
            action VARCHAR(64) NOT NULL,
            target_type VARCHAR(64) NOT NULL,
            target_id VARCHAR(128),
            target_name VARCHAR(128),
            details JSON NOT NULL DEFAULT '{}'::json,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    """))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_log_actor ON admin_audit_log (actor)"
    ))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_log_action ON admin_audit_log (action)"
    ))
    op.execute(sa.text(
        "CREATE INDEX IF NOT EXISTS ix_admin_audit_log_created_at ON admin_audit_log (created_at)"
    ))
    # GRN posting uses ON CONFLICT for idempotent receipt and batch
    # putaway writes. Older local schemas created by the compatibility
    # bootstrap did not include the matching unique constraints.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS putaway_task "
        "ADD COLUMN IF NOT EXISTS batch_number VARCHAR(128)"
    ))
    op.execute(sa.text("""
        DO $$
        BEGIN
            IF to_regclass('public.inventory_receipt_posting') IS NOT NULL THEN
                CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_posting_grn_item
                ON inventory_receipt_posting (grn_id, item_code);
            END IF;
            IF to_regclass('public.putaway_task') IS NOT NULL THEN
                CREATE UNIQUE INDEX IF NOT EXISTS uq_putaway_task_grn_item_batch
                ON putaway_task (grn_id, item_code, batch_number);
            END IF;
        END $$;
    """))
    # Older storage_location tables may still point zone_id/bin_id at
    # the legacy warehouse_zone/warehouse_bin tables. Keep existing
    # legacy rows, but enforce current store hierarchy IDs for new
    # assignments using NOT VALID foreign keys.
    op.execute(sa.text("""
        DO $$
        DECLARE
            constraint_def TEXT;
        BEGIN
            IF to_regclass('public.storage_location') IS NOT NULL THEN
                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.storage_location'::regclass
                  AND conname = 'storage_location_store_id_fkey';
                IF constraint_def IS NOT NULL
                   AND constraint_def NOT LIKE 'FOREIGN KEY (store_id) REFERENCES store(id)%' THEN
                    IF constraint_def LIKE 'FOREIGN KEY (warehouse_ref_id)%'
                       AND NOT EXISTS (
                           SELECT 1 FROM pg_constraint
                           WHERE conrelid = 'public.storage_location'::regclass
                             AND conname = 'storage_location_warehouse_ref_id_fkey'
                       ) THEN
                        ALTER TABLE storage_location RENAME CONSTRAINT
                            storage_location_store_id_fkey TO storage_location_warehouse_ref_id_fkey;
                    ELSE
                        ALTER TABLE storage_location DROP CONSTRAINT storage_location_store_id_fkey;
                    END IF;
                END IF;

                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.storage_location'::regclass
                  AND conname = 'storage_location_zone_id_fkey';
                IF constraint_def IS NOT NULL
                   AND constraint_def NOT LIKE 'FOREIGN KEY (zone_id) REFERENCES store_zone(id)%' THEN
                    ALTER TABLE storage_location DROP CONSTRAINT storage_location_zone_id_fkey;
                END IF;

                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.storage_location'::regclass
                  AND conname = 'storage_location_bin_id_fkey';
                IF constraint_def IS NOT NULL
                   AND constraint_def NOT LIKE 'FOREIGN KEY (bin_id) REFERENCES store_bin(id)%' THEN
                    ALTER TABLE storage_location DROP CONSTRAINT storage_location_bin_id_fkey;
                END IF;

                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.storage_location'::regclass AND conname = 'storage_location_store_id_fkey') THEN
                    ALTER TABLE storage_location ADD CONSTRAINT storage_location_store_id_fkey
                        FOREIGN KEY (store_id) REFERENCES store(id) ON DELETE SET NULL NOT VALID;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.storage_location'::regclass AND conname = 'storage_location_zone_id_fkey') THEN
                    ALTER TABLE storage_location ADD CONSTRAINT storage_location_zone_id_fkey
                        FOREIGN KEY (zone_id) REFERENCES store_zone(id) ON DELETE SET NULL NOT VALID;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.storage_location'::regclass AND conname = 'storage_location_bin_id_fkey') THEN
                    ALTER TABLE storage_location ADD CONSTRAINT storage_location_bin_id_fkey
                        FOREIGN KEY (bin_id) REFERENCES store_bin(id) ON DELETE SET NULL NOT VALID;
                END IF;
            END IF;
        END $$;
    """))
    # The legacy inventory movement table used warehouse_bin IDs and
    # warehouse_ref_id, while current putaway writes store_bin/store
    # identifiers. Preserve old rows but validate new references.
    op.execute(sa.text(
        "ALTER TABLE IF EXISTS inventory_movement_history "
        "ADD COLUMN IF NOT EXISTS store_id UUID, "
        "ADD COLUMN IF NOT EXISTS store_code VARCHAR(64)"
    ))
    # Remove an obsolete trigger left by the abandoned store_rack
    # schema. Current rack capacity is tracked on store_bin and is
    # updated explicitly by the putaway handler.
    op.execute(sa.text("""
        DO $$
        BEGIN
            IF to_regclass('public.inventory_location_balance') IS NOT NULL THEN
                DROP TRIGGER IF EXISTS rack_balance_change ON inventory_location_balance;
            END IF;
        END $$;
    """))
    op.execute(sa.text("""
        DO $$
        DECLARE
            constraint_def TEXT;
        BEGIN
            IF to_regclass('public.inventory_movement_history') IS NOT NULL THEN
                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.inventory_movement_history'::regclass
                  AND conname = 'fk_inventory_movement_history_store_id_store';
                IF constraint_def LIKE 'FOREIGN KEY (warehouse_ref_id)%'
                   AND NOT EXISTS (
                       SELECT 1 FROM pg_constraint
                       WHERE conrelid = 'public.inventory_movement_history'::regclass
                         AND conname = 'fk_inventory_movement_history_warehouse_ref_id_warehouse_configuration'
                   ) THEN
                    ALTER TABLE inventory_movement_history RENAME CONSTRAINT
                        fk_inventory_movement_history_store_id_store TO
                        fk_inventory_movement_history_warehouse_ref_id_warehouse_configuration;
                END IF;

                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.inventory_movement_history'::regclass
                  AND conname = 'fk_inventory_movement_history_from_bin_id_store_bin';
                IF constraint_def IS NOT NULL
                   AND constraint_def NOT LIKE 'FOREIGN KEY (from_bin_id) REFERENCES store_bin(id)%' THEN
                    ALTER TABLE inventory_movement_history DROP CONSTRAINT
                        fk_inventory_movement_history_from_bin_id_store_bin;
                END IF;

                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.inventory_movement_history'::regclass
                  AND conname = 'fk_inventory_movement_history_to_bin_id_store_bin';
                IF constraint_def IS NOT NULL
                   AND constraint_def NOT LIKE 'FOREIGN KEY (to_bin_id) REFERENCES store_bin(id)%' THEN
                    ALTER TABLE inventory_movement_history DROP CONSTRAINT
                        fk_inventory_movement_history_to_bin_id_store_bin;
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.inventory_movement_history'::regclass
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (from_bin_id) REFERENCES store_bin(id)%'
                ) THEN
                    ALTER TABLE inventory_movement_history ADD CONSTRAINT
                        fk_inventory_movement_history_from_bin_id_store_bin
                        FOREIGN KEY (from_bin_id) REFERENCES store_bin(id) ON DELETE SET NULL NOT VALID;
                END IF;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.inventory_movement_history'::regclass
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (to_bin_id) REFERENCES store_bin(id)%'
                ) THEN
                    ALTER TABLE inventory_movement_history ADD CONSTRAINT
                        fk_inventory_movement_history_to_bin_id_store_bin
                        FOREIGN KEY (to_bin_id) REFERENCES store_bin(id) ON DELETE SET NULL NOT VALID;
                END IF;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.inventory_movement_history'::regclass
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (store_id) REFERENCES store(id)%'
                ) THEN
                    ALTER TABLE inventory_movement_history ADD CONSTRAINT
                        fk_inventory_movement_history_store_id_store
                        FOREIGN KEY (store_id) REFERENCES store(id) ON DELETE SET NULL NOT VALID;
                END IF;
            END IF;
        END $$;
    """))
    # Reservations in older databases still reference the legacy
    # warehouse_configuration table, which rejects every current store.
    op.execute(sa.text("""
        DO $$
        DECLARE
            constraint_def TEXT;
        BEGIN
            IF to_regclass('public.assembly_stock_reservation') IS NOT NULL THEN
                SELECT pg_get_constraintdef(oid) INTO constraint_def
                FROM pg_constraint
                WHERE conrelid = 'public.assembly_stock_reservation'::regclass
                  AND conname = 'fk_assembly_stock_reservation_store_id_store';
                IF constraint_def LIKE 'FOREIGN KEY (store_id) REFERENCES warehouse_configuration(id)%' THEN
                    ALTER TABLE assembly_stock_reservation DROP CONSTRAINT
                        fk_assembly_stock_reservation_store_id_store;
                    ALTER TABLE assembly_stock_reservation ADD CONSTRAINT
                        fk_assembly_stock_reservation_store_id_store
                        FOREIGN KEY (store_id) REFERENCES store(id) ON DELETE SET NULL NOT VALID;
                END IF;
            END IF;
        END $$;
    """))


def upgrade():
    _dispatch_gate_defaults()
    _current_store_references()
    _notification_dispatch_and_units()
    _store_and_inventory_references()


def downgrade():
    """Move only the version marker back, so the previous release passes its own schema check.

    Nothing is removed. The previous release makes the same changes at startup,
    except for the assembly_stock_reservation store reference and two
    notification indexes, which it also works with. Downgrade to exactly 20261223_staff_supplier_link: going further
    back drops data.
    """
