"""Ensure dispatch integrity schema exists on both fresh and upgraded databases.

Revision ID: 20261213_dispatch_integrity_repair
Revises: 20261212_dispatch_integrity

This additive repair covers installations whose baseline was stamped without
running the dispatch migration. Existing rows and columns are preserved.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261213_dispatch_integrity_repair"
down_revision = "20261212_dispatch_integrity"
branch_labels = None
depends_on = None


def _table_names(bind):
    return set(sa.inspect(bind).get_table_names())


def _column_names(bind, table):
    return {column["name"] for column in sa.inspect(bind).get_columns(table)}


def _ensure_dispatch_column(bind, name, column):
    if name not in _column_names(bind, "dispatch_order"):
        op.add_column("dispatch_order", column)


def _ensure_index(bind, table, name, columns):
    indexes = {index["name"] for index in sa.inspect(bind).get_indexes(table)}
    if name not in indexes:
        op.create_index(name, table, columns)


def _ensure_foreign_key(bind, table, name, columns, referred_table, referred_columns, ondelete):
    foreign_keys = sa.inspect(bind).get_foreign_keys(table)
    if not any(fk.get("name") == name for fk in foreign_keys):
        op.create_foreign_key(name, table, referred_table, columns, referred_columns, ondelete=ondelete)


def upgrade():
    bind = op.get_bind()
    if "dispatch_order" not in _table_names(bind):
        raise RuntimeError("Cannot repair dispatch integrity: dispatch_order table is missing")

    _ensure_dispatch_column(bind, "finished_goods_request_id",
                            sa.Column("finished_goods_request_id", sa.Uuid(), nullable=True))
    _ensure_dispatch_column(bind, "gate_exit_details",
                            sa.Column("gate_exit_details", sa.JSON(), nullable=True))
    _ensure_dispatch_column(bind, "telemetry_recorded_at",
                            sa.Column("telemetry_recorded_at", sa.DateTime(timezone=True), nullable=True))
    _ensure_foreign_key(bind, "dispatch_order", "fk_dispatch_finished_goods_request",
                        ["finished_goods_request_id"], "finished_goods_request", ["id"], "RESTRICT")
    _ensure_index(bind, "dispatch_order", "ix_dispatch_order_finished_goods_request_id",
                  ["finished_goods_request_id"])

    dispatch_columns = {
        "current_location": sa.String(255),
        "distance_travelled_km": sa.Numeric(10, 2),
        "remaining_distance_km": sa.Numeric(10, 2),
        "eta_minutes": sa.Numeric(10, 2),
        "route_path": sa.String(255),
        "route_deviation": sa.String(128),
        "driver_status": sa.String(64),
    }
    existing_columns = {column["name"]: column for column in sa.inspect(bind).get_columns("dispatch_order")}
    if "warehouse_id" in existing_columns:
        op.alter_column("dispatch_order", "warehouse_id",
                        existing_type=sa.String(64), server_default=None)
    for name, type_ in dispatch_columns.items():
        existing = existing_columns.get(name)
        if existing and (not existing["nullable"] or existing.get("default") is not None):
            op.alter_column("dispatch_order", name, existing_type=type_,
                            nullable=True, server_default=None)

    tables = _table_names(bind)
    if "dispatch_stock_allocation" not in tables:
        op.create_table(
            "dispatch_stock_allocation",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("dispatch_id", sa.Uuid(), sa.ForeignKey("dispatch_order.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("dispatch_item_id", sa.Uuid(), sa.ForeignKey("dispatch_item.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("balance_id", sa.Uuid(), sa.ForeignKey("inventory_location_balance.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("quantity", sa.Numeric(18, 4), nullable=False),
            sa.Column("status", sa.String(16), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("dispatch_item_id", "balance_id", name="uq_dispatch_item_balance"),
            sa.CheckConstraint("quantity > 0", name="ck_dispatch_allocation_positive"),
        )
    elif not {"id", "dispatch_id", "dispatch_item_id", "balance_id", "quantity", "status", "created_at"}.issubset(
        _column_names(bind, "dispatch_stock_allocation")
    ):
        raise RuntimeError("Cannot repair partial dispatch_stock_allocation table without risking stored data")
    _ensure_index(bind, "dispatch_stock_allocation", "ix_dispatch_stock_allocation_dispatch_id", ["dispatch_id"])

    tables = _table_names(bind)
    if "dispatch_gate_exception" not in tables:
        op.create_table(
            "dispatch_gate_exception",
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("dispatch_id", sa.Uuid(), sa.ForeignKey("dispatch_order.id", ondelete="CASCADE"), nullable=False),
            sa.Column("expected_vehicle", sa.String(64)),
            sa.Column("expected_driver", sa.String(128)),
            sa.Column("actual_vehicle", sa.String(64)),
            sa.Column("actual_driver", sa.String(128)),
            sa.Column("verification_result", sa.String(32), nullable=False),
            sa.Column("mismatch_reason", sa.Text(), nullable=False),
            sa.Column("security_officer_id", sa.String(128), nullable=False),
            sa.Column("status", sa.String(16), nullable=False),
            sa.Column("resolution_action", sa.String(32)),
            sa.Column("resolution_notes", sa.Text()),
            sa.Column("resolved_by", sa.String(128)),
            sa.Column("resolved_at", sa.DateTime(timezone=True)),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
    elif not {"id", "dispatch_id", "verification_result", "mismatch_reason", "security_officer_id",
              "status", "created_at", "updated_at"}.issubset(_column_names(bind, "dispatch_gate_exception")):
        raise RuntimeError("Cannot repair partial dispatch_gate_exception table without risking stored data")
    _ensure_index(bind, "dispatch_gate_exception", "ix_dispatch_gate_exception_dispatch_id", ["dispatch_id"])


def downgrade():
    raise RuntimeError("Dispatch integrity schema is additive; restore a verified backup to roll back")
