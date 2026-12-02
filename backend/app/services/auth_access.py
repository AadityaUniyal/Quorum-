"""
Document Authorization & Tenant Access Service

Enforces role-based and organization-scoped multi-tenant data boundaries.
Prevents Insecure Direct Object References (IDOR) across documents, RAG queries,
reviews, exports, and comments.

Isolation rules (deny by default):
  * A user can always read documents they uploaded.
  * A user who belongs to an organization can read documents of that SAME organization.
  * Nothing else. Users without an organization are NOT a shared pool: they only
    ever see their own uploads (this includes ADMINs; platform administration of
    user accounts is separate from document access).
"""

from fastapi import HTTPException, status
from sqlalchemy.orm import Query

from app.models.auth import User, UserRole
from app.models.document import Document


def can_read_document(user: User, doc: Document) -> bool:
    """Determines whether a user has read access to a document."""
    if not user or not doc:
        return False

    if doc.uploaded_by is not None and doc.uploaded_by == user.id:
        return True

    if user.organization_id is not None and doc.organization_id is not None:
        return user.organization_id == doc.organization_id

    return False


def can_write_document(user: User, doc: Document) -> bool:
    """Determines whether a user has write/modification access to a document."""
    if not user or not doc:
        return False

    # VIEWER cannot modify documents
    if user.role == UserRole.VIEWER:
        return False

    if not can_read_document(user, doc):
        return False

    return user.role in (UserRole.ADMIN, UserRole.OPERATOR, UserRole.REVIEWER)


def require_document_read(user: User, doc: Document | None) -> Document:
    """
    Validates document existence and read authorization.
    Unauthorized access returns 404 (not 403) so document IDs can't be probed.
    """
    if not doc or doc.deleted_at is not None or not can_read_document(user, doc):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found."
        )
    return doc


def require_document_write(user: User, doc: Document | None) -> Document:
    """
    Validates document existence and write authorization.
    Raises 404 if missing or not visible to the user, 403 if visible but read-only.
    """
    doc = require_document_read(user, doc)
    if not can_write_document(user, doc):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this document."
        )
    return doc


def filter_documents_for_user(query: Query, user: User) -> Query:
    """Applies multi-tenant filters to a SQLAlchemy document query."""
    query = query.filter(Document.deleted_at.is_(None))

    if user.organization_id is not None:
        return query.filter(
            (Document.organization_id == user.organization_id) | (Document.uploaded_by == user.id)
        )

    return query.filter(Document.uploaded_by == user.id)
