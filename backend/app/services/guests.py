"""Guest workspaces: try Quorum on the real pipeline without signing up.

A guest is an ordinary OPERATOR account flagged ``is_guest`` with a random, never-shown password. Everything it
creates is private to it (the normal tenancy rules apply) and is deleted, with the account, once it is older than
``GUEST_TTL_HOURS``. Expired guests are purged whenever a new guest is created, so no scheduler is needed.
"""

import logging
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.config import settings
from app.models.api_key import ApiKey
from app.models.audit import AuditLog
from app.models.auth import OrganizationMember, RefreshSession, User, UserRole
from app.models.bookmark import Bookmark
from app.models.comment import Comment
from app.models.document import Document, DocumentFile, DocumentVersion, ExtractedField, ReviewTask
from app.models.finops import TokenUsage
from app.models.notification import Notification
from app.models.outbox import OutboxEvent
from app.models.user_profile import UserProfile
from app.core.security import get_password_hash

logger = logging.getLogger(__name__)

GUEST_EMAIL_DOMAIN = "guest.example.com"  # reserved domain (RFC 2606): never a real mailbox


def create_guest(db: Session) -> User:
    user = User(
        email=f"guest-{secrets.token_hex(6)}@{GUEST_EMAIL_DOMAIN}",
        hashed_password=get_password_hash(secrets.token_urlsafe(32)),  # random, never shown: guests cannot log in again
        full_name="Guest",
        role=UserRole.OPERATOR,
        is_verified=True,
        is_guest=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def guest_expires_at(user: User) -> datetime | None:
    if not getattr(user, "is_guest", False) or user.created_at is None:
        return None
    created = user.created_at if user.created_at.tzinfo else user.created_at.replace(tzinfo=UTC)
    return created + timedelta(hours=settings.GUEST_TTL_HOURS)


def purge_expired_guests(db: Session, now: datetime | None = None) -> int:
    """Delete guests older than the TTL together with everything they created. Returns how many were removed."""
    now = now or datetime.now(UTC)
    cutoff = (now - timedelta(hours=settings.GUEST_TTL_HOURS)).replace(tzinfo=None)
    guest_ids = [u.id for u in db.query(User.id).filter(User.is_guest.is_(True), User.created_at < cutoff).all()]
    if not guest_ids:
        return 0

    docs = db.query(Document.id, Document.file_path).filter(Document.uploaded_by.in_(guest_ids)).all()
    doc_ids = [d.id for d in docs]

    # Outside the database: search index entries and files on disk. Best effort; the rows go regardless.
    from app.services.storage import delete_stored_file
    from app.services.vector_store import delete_document_from_vector_store

    for d in docs:
        try:
            delete_document_from_vector_store(str(d.id))
        except Exception as err:  # pragma: no cover - depends on the optional vector store
            logger.warning("Could not remove guest document %s from the search index: %s", d.id, err)
        if d.file_path:
            delete_stored_file(d.file_path)

    def drop(model, *criteria):
        db.query(model).filter(*criteria).delete(synchronize_session=False)

    if doc_ids:
        for model in (ExtractedField, DocumentVersion, ReviewTask, DocumentFile, Comment, OutboxEvent):
            drop(model, model.document_id.in_(doc_ids))
        drop(AuditLog, AuditLog.document_id.in_(doc_ids))
        drop(Document, Document.id.in_(doc_ids))

    drop(AuditLog, AuditLog.user_id.in_(guest_ids))
    for model in (ApiKey, RefreshSession, OrganizationMember, Bookmark, Notification, UserProfile, Comment, TokenUsage):
        drop(model, model.user_id.in_(guest_ids))
    drop(User, User.id.in_(guest_ids))
    db.commit()
    logger.info("Purged %d expired guest workspace(s) and %d document(s)", len(guest_ids), len(doc_ids))
    return len(guest_ids)
