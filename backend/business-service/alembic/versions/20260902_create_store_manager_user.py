"""Create store_manager_user table without creating accounts.

Revision ID: 20260902_create_store_manager_user
Revises: 20260902_create_store_zone
Create Date: 2026-09-02
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers, used by Alembic.
revision: str = "20260902_store_mgr_user"
down_revision: str = "20260902_create_store_zone"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    tables = set(inspector.get_table_names())

    if "store_manager_user" not in tables:
        op.create_table(
            "store_manager_user",
            sa.Column("id", UUID(as_uuid=True), primary_key=True),
            sa.Column("store_id", UUID(as_uuid=True), sa.ForeignKey("store.id", ondelete="RESTRICT"), nullable=False),
            sa.Column("employee_id", sa.String(64), nullable=False, unique=True),
            sa.Column("username", sa.String(64), nullable=False, unique=True),
            sa.Column("full_name", sa.String(128), nullable=False),
            sa.Column("email", sa.String(128), nullable=False, unique=True),
            sa.Column("password_hash", sa.String(256), nullable=False),
            sa.Column("status", sa.String(32), nullable=False, server_default="ACTIVE"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_store_manager_user_store_id", "store_manager_user", ["store_id"])
        op.create_index("ix_store_manager_user_employee_id", "store_manager_user", ["employee_id"])
        op.create_index("ix_store_manager_user_username", "store_manager_user", ["username"])
        op.create_index("ix_store_manager_user_email", "store_manager_user", ["email"])
        op.create_index("ix_store_manager_user_status", "store_manager_user", ["status"])



def downgrade() -> None:
    op.drop_table("store_manager_user")
