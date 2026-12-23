"""Link supplier-role staff accounts to the supplier company they represent.

Revision ID: 20261223_staff_supplier_link
Revises: 20261213_dispatch_integrity_repair

Additive and nullable: existing staff rows are untouched.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261223_staff_supplier_link"
down_revision = "20261213_dispatch_integrity_repair"
branch_labels = None
depends_on = None

TABLE = "store_manager_user"
INDEX = "ix_store_manager_user_supplier_id"


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    # Local databases may already have the column from the startup compatibility check.
    if "supplier_id" not in {column["name"] for column in inspector.get_columns(TABLE)}:
        op.add_column(TABLE, sa.Column("supplier_id", sa.UUID(), sa.ForeignKey("supplier.id", ondelete="RESTRICT"),
                                       nullable=True))
    if INDEX not in {index["name"] for index in inspector.get_indexes(TABLE)}:
        op.create_index(INDEX, TABLE, ["supplier_id"])


def downgrade() -> None:
    op.drop_index(INDEX, table_name=TABLE)
    op.drop_column(TABLE, "supplier_id")
