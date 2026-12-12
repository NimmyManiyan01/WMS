"""Reconcile historically startup-created schema using a frozen, additive snapshot.

No tables/columns/rows are deleted, renamed, or replaced. New columns on
existing tables are nullable to preserve records without inventing values.
Revision ID: 20261211_schema_alignment
Revises: 20261211_python_auth
"""
import json
from pathlib import Path

from alembic import op
import sqlalchemy as sa

revision = "20261211_schema_alignment"
down_revision = "20261211_python_auth"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    snapshot = json.loads((Path(__file__).parents[1] / "schema_20261211.json").read_text(encoding="utf-8"))
    existing = set(sa.inspect(bind).get_table_names())
    created = []
    for table in snapshot:
        if table["name"] not in existing:
            op.execute(sa.text(table["create"]))
            created.append(table)
        else:
            columns = {column["name"] for column in sa.inspect(bind).get_columns(table["name"])}
            for column in table["columns"]:
                if column["name"] not in columns:
                    op.execute(sa.text(f'ALTER TABLE "{table["name"]}" ADD COLUMN {column["sql"]}'))
    # All referenced tables exist before adding FKs, including circular ASN /
    # replacement references. Do not impose new constraints on historical rows.
    for table in created:
        for index in table["indexes"]:
            op.execute(sa.text(index))
    for table in created:
        for foreign_key in table["foreign_keys"]:
            op.execute(sa.text(foreign_key["sql"]))


def downgrade():
    # Deliberately irreversible: removing this compatibility schema loses data.
    raise RuntimeError("Restore a reviewed database backup to roll back schema alignment")
