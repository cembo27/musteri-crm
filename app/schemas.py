"""FastAPI istek ve yanıt şemaları (Pydantic v2)."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=128)


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: Literal["admin", "staff"] = "staff"


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: Literal["admin", "staff"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)


class TagCreate(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    color: str = Field(default="#0f766e", pattern=r"^#[0-9a-fA-F]{6}$")


class CustomerCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=160)
    company: str = Field(default="", max_length=160)
    email: str = Field(default="", max_length=180)
    phone: str = Field(default="", max_length=60)
    city: str = Field(default="", max_length=100)
    address: str = Field(default="", max_length=500)
    status: Literal["lead", "active", "vip", "inactive"] = "active"
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    tag_ids: list[int] = Field(default_factory=list)

    @field_validator("full_name", "company", "email", "phone", "city", "address")
    @classmethod
    def strip_text(cls, v: str) -> str:
        return v.strip()


class CustomerUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=160)
    company: str | None = Field(default=None, max_length=160)
    email: str | None = Field(default=None, max_length=180)
    phone: str | None = Field(default=None, max_length=60)
    city: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=500)
    status: Literal["lead", "active", "vip", "inactive"] | None = None
    custom_fields: dict[str, Any] | None = None
    tag_ids: list[int] | None = None


class NoteCreate(BaseModel):
    note_type: Literal["note", "call", "meeting", "email", "task"] = "note"
    content: str = Field(min_length=1, max_length=4000)
    remind_at: datetime | None = None


class NoteUpdate(BaseModel):
    content: str | None = Field(default=None, min_length=1, max_length=4000)
    note_type: Literal["note", "call", "meeting", "email", "task"] | None = None
    remind_at: datetime | None = None
    is_done: bool | None = None
