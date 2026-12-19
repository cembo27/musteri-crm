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


class RawMaterialCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    sku: str = Field(default="", max_length=80)
    category: str = Field(default="", max_length=240)
    category_id: int | None = None
    unit: str = Field(default="kg", min_length=1, max_length=30)
    quantity: float = Field(default=0, ge=0)
    min_stock: float = Field(default=0, ge=0)
    unit_cost: float = Field(default=0, ge=0)
    supplier: str = Field(default="", max_length=160)
    location: str = Field(default="", max_length=160)
    notes: str = Field(default="", max_length=2000)
    custom_fields: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name", "sku", "category", "unit", "supplier", "location", "notes")
    @classmethod
    def strip_material_text(cls, v: str) -> str:
        return v.strip()


class RawMaterialUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    sku: str | None = Field(default=None, max_length=80)
    category: str | None = Field(default=None, max_length=240)
    category_id: int | None = None
    unit: str | None = Field(default=None, min_length=1, max_length=30)
    min_stock: float | None = Field(default=None, ge=0)
    unit_cost: float | None = Field(default=None, ge=0)
    supplier: str | None = Field(default=None, max_length=160)
    location: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=2000)
    custom_fields: dict[str, Any] | None = None


class StockMovementCreate(BaseModel):
    movement_type: Literal["in", "out", "adjust"]
    quantity: float = Field(ge=0)
    note: str = Field(default="", max_length=500)


class MaterialCategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    parent_id: int | None = None
    kind: Literal["oil", "lye", "fragrance", "additive", "packaging", "general"] = "general"
    color: str = Field(default="#0f766e", pattern=r"^#[0-9a-fA-F]{6}$")
    sort_order: int = Field(default=100, ge=0, le=10000)


class MaterialCategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    parent_id: int | None = None
    kind: Literal["oil", "lye", "fragrance", "additive", "packaging", "general"] | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    sort_order: int | None = Field(default=None, ge=0, le=10000)


class SoapIngredientInput(BaseModel):
    role: Literal["oil", "additive"] = "oil"
    category: str = Field(default="", max_length=160)
    name: str = Field(min_length=1, max_length=160)
    grams: float = Field(gt=0)
    sap_naoh: float = Field(default=0, ge=0, le=0.5)
    material_id: int | None = None
    unit_cost_per_kg: float = Field(default=0, ge=0)


class SoapBatchCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: str = Field(default="", max_length=100)
    lye_type: Literal["NaOH", "KOH"] = "NaOH"
    superfat_pct: float = Field(default=5.0, ge=0, le=30)
    water_pct: float = Field(default=33.0, ge=15, le=100)
    cure_loss_pct: float = Field(default=12.0, ge=0, le=50)
    bar_weight_g: float = Field(default=100.0, gt=0, le=5000)
    lye_material_id: int | None = None
    lye_cost_per_kg: float = Field(default=0, ge=0)
    ingredients: list[SoapIngredientInput] = Field(min_length=1)
    deduct_from_stock: bool = False
    notes: str = Field(default="", max_length=2000)


class ProductCategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    parent_id: int | None = None
    color: str = Field(default="#0f766e", pattern=r"^#[0-9a-fA-F]{6}$")
    sort_order: int = Field(default=100, ge=0, le=10000)


class ProductCategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    parent_id: int | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    sort_order: int | None = Field(default=None, ge=0, le=10000)


class ProductIngredientInput(BaseModel):
    material_id: int
    quantity: float = Field(gt=0)
    unit: str = Field(default="gr", min_length=1, max_length=30)


class SalesProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    sku: str = Field(default="", max_length=80)
    category_id: int | None = None
    category: str = Field(default="", max_length=300)
    unit: str = Field(default="adet", min_length=1, max_length=30)
    stock_qty: float = Field(default=0, ge=0)
    min_stock: float = Field(default=0, ge=0)
    extra_cost: float = Field(default=0, ge=0)
    sale_price: float = Field(default=0, ge=0)
    notes: str = Field(default="", max_length=2000)
    custom_fields: dict[str, Any] = Field(default_factory=dict)
    ingredients: list[ProductIngredientInput] = Field(default_factory=list)
    deduct_raw_materials: bool = False

    @field_validator("name", "sku", "category", "unit", "notes")
    @classmethod
    def strip_product_text(cls, v: str) -> str:
        return v.strip()


class SalesProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=180)
    sku: str | None = Field(default=None, max_length=80)
    category_id: int | None = None
    category: str | None = Field(default=None, max_length=300)
    unit: str | None = Field(default=None, min_length=1, max_length=30)
    min_stock: float | None = Field(default=None, ge=0)
    extra_cost: float | None = Field(default=None, ge=0)
    sale_price: float | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=2000)
    custom_fields: dict[str, Any] | None = None
    ingredients: list[ProductIngredientInput] | None = None


class ProductStockActionCreate(BaseModel):
    action_type: Literal["produce", "sale", "return_materials", "adjust"]
    quantity: float = Field(ge=0)
    affect_raw_materials: bool = True
    note: str = Field(default="", max_length=500)


