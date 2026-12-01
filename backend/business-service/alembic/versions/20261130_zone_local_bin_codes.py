"""Allow bin numbers to restart inside each zone.

Revision ID: 20261130_zone_local_bin_codes
Revises: 20261127_store_manager_runtime_fields
"""
from alembic import op
import sqlalchemy as sa


revision = "20261130_zone_local_bin_codes"
down_revision = "20261127_store_manager_runtime_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "store_bin" not in set(inspector.get_table_names()):
        return

    for constraint in inspector.get_unique_constraints("store_bin"):
        if constraint.get("column_names") == ["store_id", "bin_code"] and constraint.get("name"):
            op.drop_constraint(constraint["name"], "store_bin", type_="unique")


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "store_bin" not in set(inspector.get_table_names()):
        return

    existing = {
        tuple(constraint.get("column_names") or ())
        for constraint in inspector.get_unique_constraints("store_bin")
    }
    if ("store_id", "bin_code") not in existing:
        op.create_unique_constraint(
            "uq_store_bin_code_scoped", "store_bin", ["store_id", "bin_code"]
        )
