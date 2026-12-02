"""Guest workspaces: flag users created by the one-click demo so they can be expired.

Revision ID: 0004_guest_users
Revises: 0003_audit_log_indexes
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004_guest_users"
down_revision: Union[str, None] = "0003_audit_log_indexes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("is_guest", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_index("ix_users_is_guest", "users", ["is_guest"], if_not_exists=True)


def downgrade() -> None:
    op.drop_index("ix_users_is_guest", table_name="users", if_exists=True)
    with op.batch_alter_table("users") as batch:
        batch.drop_column("is_guest")
