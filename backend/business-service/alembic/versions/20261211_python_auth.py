"""Add revocable Python authentication without altering business data.

Revision ID: 20261211_python_auth
Revises: 20261130_zone_local_bin_codes
"""
from alembic import op
import sqlalchemy as sa

revision = "20261211_python_auth"
down_revision = "20261130_zone_local_bin_codes"
branch_labels = None
depends_on = None


def upgrade():
    # Global staff can exist before the first real store is configured.
    op.alter_column("store_manager_user", "store_id", existing_type=sa.Uuid(), nullable=True)
    op.create_table("auth_session",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("account_kind", sa.String(16), nullable=False),
        sa.Column("credential_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_auth_session_account_id", "auth_session", ["account_id"])
    op.create_index("ix_auth_session_expires_at", "auth_session", ["expires_at"])
    op.create_table("auth_login_attempt",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("identity_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_auth_login_attempt_identity_hash", "auth_login_attempt", ["identity_hash"])
    op.create_index("ix_auth_login_attempt_created_at", "auth_login_attempt", ["created_at"])
    op.create_table("auth_upload",
        sa.Column("path", sa.String(512), primary_key=True),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_auth_upload_supplier_id", "auth_upload", ["supplier_id"])


def downgrade():
    # Explicitly invoked downgrade removes authentication state only.
    op.drop_table("auth_upload")
    op.drop_table("auth_login_attempt")
    op.drop_table("auth_session")
