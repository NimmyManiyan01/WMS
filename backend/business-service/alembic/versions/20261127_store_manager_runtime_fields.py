"""Add all fields used by the store manager account ORM.

Revision ID: 20261127_store_manager_runtime_fields
Revises: 20261127_admin_audit_logs
"""
from alembic import op
import sqlalchemy as sa


revision = "20261127_store_manager_runtime_fields"
down_revision = "20261127_admin_audit_logs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "store_manager_user" not in set(inspector.get_table_names()):
        return

    columns = {column["name"] for column in inspector.get_columns("store_manager_user")}
    additions = [
        ("role", sa.String(64), False, "'Store Manager'"),
        ("applications", sa.JSON(), False, sa.text("'[\"WMS\"]'::json")),
        ("shift_name", sa.String(64), True, None),
        ("assembly_unit_code", sa.String(64), True, None),
        ("page_permissions", sa.JSON(), False, sa.text("'{}'::json")),
        ("auth_token_hash", sa.String(128), True, None),
        ("last_login", sa.DateTime(timezone=True), True, None),
    ]
    for name, type_, nullable, default in additions:
        if name not in columns:
            op.add_column(
                "store_manager_user",
                sa.Column(name, type_, nullable=nullable, server_default=default),
            )


def downgrade() -> None:
    # Keep the compatibility columns during downgrade to avoid breaking the
    # running store-manager authentication flow on databases shared by versions.
    pass
