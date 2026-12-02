from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr

from app.models.auth import UserRole


class UserCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    role: UserRole | None = UserRole.VIEWER


class UserLogin(BaseModel):
    email: EmailStr
    password: str
    totp_code: str | None = None


class UserResponse(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    role: UserRole
    created_at: datetime | None = None
    totp_enabled: bool = False
    is_guest: bool = False
    guest_expires_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class Token(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str


class RefreshTokenRequest(BaseModel):
    refresh_token: str


class TokenData(BaseModel):
    email: str | None = None
    role: UserRole | None = None
    user_id: UUID | None = None


class UserUpdate(BaseModel):
    full_name: str | None = None
    email: EmailStr | None = None


class ChangePassword(BaseModel):
    current_password: str
    new_password: str


class UserRoleUpdate(BaseModel):
    role: UserRole
