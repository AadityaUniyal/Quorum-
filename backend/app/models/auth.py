import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import Boolean, Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy import false as sql_false
from sqlalchemy.orm import relationship

from app.database import GUID, Base


class UserRole(enum.StrEnum):
    ADMIN = "ADMIN"
    REVIEWER = "REVIEWER"
    OPERATOR = "OPERATOR"
    VIEWER = "VIEWER"


class Organization(Base):
    __tablename__ = "organizations"

    id = Column(GUID, primary_key=True, default=uuid.uuid4)
    name = Column(String, nullable=False)
    slug = Column(String, unique=True, index=True, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None))

    members = relationship("OrganizationMember", back_populates="organization", cascade="all, delete-orphan")


class OrganizationMember(Base):
    __tablename__ = "organization_members"

    id = Column(GUID, primary_key=True, default=uuid.uuid4)
    organization_id = Column(GUID, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(GUID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String, default="MEMBER", nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None))

    organization = relationship("Organization", back_populates="members")
    user = relationship("User")


class User(Base):
    __tablename__ = "users"

    id = Column(GUID, primary_key=True, default=uuid.uuid4)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(Enum(UserRole), default=UserRole.VIEWER, nullable=False)
    organization_id = Column(GUID, ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True)
    token_version = Column(Integer, default=1, nullable=False)

    profile = relationship("UserProfile", back_populates="user", uselist=False)
    created_at = Column(DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None))

    # 2FA / TOTP fields (Roadmap 1.2)
    totp_secret = Column(String, nullable=True)       # base32 TOTP secret
    totp_enabled = Column(Boolean, default=False, nullable=False)  # whether 2FA is active

    # Email Verification fields (Roadmap 1.2)
    is_verified = Column(Boolean, default=False, nullable=False)
    # Guest workspace (one-click demo): deleted with all its data after settings.GUEST_TTL_HOURS
    is_guest = Column(Boolean, default=False, nullable=False, server_default=sql_false(), index=True)

    @property
    def guest_expires_at(self):
        from app.services.guests import guest_expires_at

        return guest_expires_at(self)
    verification_token = Column(String, nullable=True)
    verification_token_expires_at = Column(DateTime, nullable=True)

    refresh_sessions = relationship("RefreshSession", back_populates="user", cascade="all, delete-orphan")


class RefreshSession(Base):
    """
    Persistent Refresh Token Session & Family Tracking.
    Guarantees replay attack detection and atomic single-token rotation.
    """
    __tablename__ = "refresh_sessions"

    id = Column(GUID, primary_key=True, default=uuid.uuid4)
    user_id = Column(GUID, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_family_id = Column(String, nullable=False, index=True)
    current_jti_hash = Column(String, nullable=False, index=True)
    created_at = Column(DateTime, default=lambda: datetime.now(UTC).replace(tzinfo=None))
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)
    last_rotated_at = Column(DateTime, nullable=True)
    ip_hash = Column(String, nullable=True)
    user_agent = Column(String, nullable=True)

    user = relationship("User", back_populates="refresh_sessions")
