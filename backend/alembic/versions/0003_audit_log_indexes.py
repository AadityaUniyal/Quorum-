"""Index the audit trail for the queries the app runs: newest first, and per document.

Revision ID: 0003_audit_log_indexes
Revises: 0002_document_files
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003_audit_log_indexes"
down_revision: Union[str, None] = "0002_document_files"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index("ix_audit_logs_timestamp", "audit_logs", ["timestamp"], if_not_exists=True)
    op.create_index("ix_audit_logs_document_id", "audit_logs", ["document_id"], if_not_exists=True)
    op.create_index("ix_audit_logs_user_id", "audit_logs", ["user_id"], if_not_exists=True)


def downgrade() -> None:
    op.drop_index("ix_audit_logs_user_id", table_name="audit_logs", if_exists=True)
    op.drop_index("ix_audit_logs_document_id", table_name="audit_logs", if_exists=True)
    op.drop_index("ix_audit_logs_timestamp", table_name="audit_logs", if_exists=True)
