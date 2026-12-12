"""Add durable dispatch reservations, gate exceptions and telemetry provenance.

No existing business rows are removed or overwritten. Previously defaulted
telemetry remains stored but is not presented as measured telemetry without
provenance. This migration is prepared for deployment, never run on the live DB.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261212_dispatch_integrity"
down_revision = "20261211_schema_alignment"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("dispatch_order", "warehouse_id", server_default=None)
    op.add_column("dispatch_order", sa.Column("finished_goods_request_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_dispatch_finished_goods_request", "dispatch_order", "finished_goods_request", ["finished_goods_request_id"], ["id"], ondelete="RESTRICT")
    op.create_index("ix_dispatch_order_finished_goods_request_id", "dispatch_order", ["finished_goods_request_id"])
    op.add_column("dispatch_order", sa.Column("gate_exit_details", sa.JSON(), nullable=True))
    op.add_column("dispatch_order", sa.Column("telemetry_recorded_at", sa.DateTime(timezone=True), nullable=True))
    for column in ("current_location", "distance_travelled_km", "remaining_distance_km", "eta_minutes", "route_path", "route_deviation", "driver_status"):
        op.alter_column("dispatch_order", column, nullable=True, server_default=None)
    op.create_table("dispatch_stock_allocation",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("dispatch_id", sa.Uuid(), sa.ForeignKey("dispatch_order.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("dispatch_item_id", sa.Uuid(), sa.ForeignKey("dispatch_item.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("balance_id", sa.Uuid(), sa.ForeignKey("inventory_location_balance.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("quantity", sa.Numeric(18, 4), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("dispatch_item_id", "balance_id", name="uq_dispatch_item_balance"),
        sa.CheckConstraint("quantity > 0", name="ck_dispatch_allocation_positive"))
    op.create_index("ix_dispatch_stock_allocation_dispatch_id", "dispatch_stock_allocation", ["dispatch_id"])
    op.create_table("dispatch_gate_exception",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("dispatch_id", sa.Uuid(), sa.ForeignKey("dispatch_order.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expected_vehicle", sa.String(64)), sa.Column("expected_driver", sa.String(128)),
        sa.Column("actual_vehicle", sa.String(64)), sa.Column("actual_driver", sa.String(128)),
        sa.Column("verification_result", sa.String(32), nullable=False), sa.Column("mismatch_reason", sa.Text(), nullable=False),
        sa.Column("security_officer_id", sa.String(128), nullable=False), sa.Column("status", sa.String(16), nullable=False),
        sa.Column("resolution_action", sa.String(32)), sa.Column("resolution_notes", sa.Text()),
        sa.Column("resolved_by", sa.String(128)), sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_dispatch_gate_exception_dispatch_id", "dispatch_gate_exception", ["dispatch_id"])


def downgrade():
    raise RuntimeError("Dispatch allocations and gate evidence require a reviewed preservation plan before rollback")
