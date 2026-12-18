"""Müşteri CRM — FastAPI Backend ve Web Sunucusu."""

import csv
import io
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import psycopg
from fastapi import Depends, FastAPI, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from psycopg.types.json import Jsonb

from app.auth import (
    create_access_token,
    ensure_initial_admin,
    get_current_user,
    hash_password,
    require_admin,
    verify_password,
)
from app.config import settings
from app.database import close_pool, get_conn, init_pool, run_migrations
from app.schemas import (
    ChangePasswordRequest,
    CustomerCreate,
    CustomerUpdate,
    LoginRequest,
    NoteCreate,
    NoteUpdate,
    TagCreate,
    UserCreate,
    UserUpdate,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_pool()
    run_migrations()
    ensure_initial_admin()
    yield
    close_pool()


app = FastAPI(
    title="Harbor API",
    version="1.0.0",
    description="Harbor — Ubuntu ve PostgreSQL tabanlı çoklu cihaz erişimli Müşteri Yönetim Sistemi",
    lifespan=lifespan,
)

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


def _clean_custom_fields(raw: dict[str, Any] | None) -> dict[str, str]:
    if not raw:
        return {}
    cleaned: dict[str, str] = {}
    for k, v in raw.items():
        key = str(k).strip()
        if not key:
            continue
        val = "" if v is None else str(v).strip()
        if val != "":
            cleaned[key] = val
    return cleaned


def _fetch_customer_full(conn: psycopg.Connection, customer_id: int) -> dict[str, Any] | None:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                c.id, c.full_name, c.company, c.email, c.phone, c.city, c.address,
                c.status, c.custom_fields, c.created_by, c.deleted_at,
                c.created_at, c.updated_at,
                COALESCE(
                    (
                        SELECT json_agg(
                            json_build_object('id', t.id, 'name', t.name, 'color', t.color)
                            ORDER BY t.name
                        )
                        FROM customer_tags ct
                        JOIN tags t ON t.id = ct.tag_id
                        WHERE ct.customer_id = c.id
                    ),
                    '[]'::json
                ) AS tags
            FROM customers c
            WHERE c.id = %s
            """,
            (customer_id,),
        )
        customer = cur.fetchone()
        if not customer:
            return None

        cur.execute(
            """
            SELECT
                n.id, n.customer_id, n.author_id, n.note_type, n.content,
                n.remind_at, n.is_done, n.created_at,
                COALESCE(u.full_name, 'Sistem') AS author_name
            FROM customer_notes n
            LEFT JOIN users u ON u.id = n.author_id
            WHERE n.customer_id = %s
            ORDER BY n.created_at DESC
            """,
            (customer_id,),
        )
        customer["notes"] = cur.fetchall()
        return customer


# ---------------------------------------------------------------------------
# Sistem Sağlık Kontrolü
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                cur.fetchone()
        return {"status": "ok", "database": "postgresql"}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Veritabanı bağlantı hatası: {exc}") from exc


# ---------------------------------------------------------------------------
# Kimlik Doğrulama (Auth)
# ---------------------------------------------------------------------------
@app.post("/api/auth/login")
def login(body: LoginRequest, response: Response):
    email = body.email.strip().lower()
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, full_name, email, password_hash, role, is_active, created_at
                FROM users
                WHERE email = %s
                """,
                (email,),
            )
            user = cur.fetchone()

    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta veya şifre hatalı.",
        )

    if not user["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kullanıcı hesabı devre dışı bırakılmış.",
        )

    token = create_access_token(user["id"], user["email"], user["role"])
    response.set_cookie(
        key=settings.COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=settings.TOKEN_EXPIRE_HOURS * 3600,
        path="/",
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "full_name": user["full_name"],
            "email": user["email"],
            "role": user["role"],
        },
    }


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(key=settings.COOKIE_NAME, path="/")
    return {"message": "Çıkış yapıldı."}


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(get_current_user)):
    return {
        "id": user["id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "role": user["role"],
    }


@app.post("/api/auth/change-password")
def change_password(
    body: ChangePasswordRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM users WHERE id = %s", (user["id"],))
            row = cur.fetchone()
            if not row or not verify_password(body.current_password, row["password_hash"]):
                raise HTTPException(status_code=400, detail="Mevcut şifreniz yanlış.")

            cur.execute(
                "UPDATE users SET password_hash = %s WHERE id = %s",
                (hash_password(body.new_password), user["id"]),
            )
        conn.commit()
    return {"message": "Şifreniz başarıyla güncellendi."}


# ---------------------------------------------------------------------------
# Kullanıcı Yönetimi (Sadece Admin)
# ---------------------------------------------------------------------------
@app.get("/api/users")
def list_users(_admin: dict[str, Any] = Depends(require_admin)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, full_name, email, role, is_active, created_at
                FROM users
                ORDER BY created_at ASC
                """
            )
            return cur.fetchall()


@app.post("/api/users", status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, _admin: dict[str, Any] = Depends(require_admin)):
    email = body.email.strip().lower()
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id, full_name, email, role, is_active, created_at
                    """,
                    (body.full_name.strip(), email, hash_password(body.password), body.role),
                )
                created = cur.fetchone()
            conn.commit()
        return created
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(
            status_code=409,
            detail="Bu e-posta adresiyle kayıtlı bir kullanıcı zaten var.",
        ) from exc


@app.patch("/api/users/{user_id}")
def update_user(
    user_id: int,
    body: UserUpdate,
    admin: dict[str, Any] = Depends(require_admin),
):
    if user_id == admin["id"] and body.is_active is False:
        raise HTTPException(status_code=400, detail="Kendi hesabınızı pasif yapamazsınız.")

    updates: list[str] = []
    params: list[Any] = []
    if body.full_name is not None:
        updates.append("full_name = %s")
        params.append(body.full_name.strip())
    if body.role is not None:
        updates.append("role = %s")
        params.append(body.role)
    if body.is_active is not None:
        updates.append("is_active = %s")
        params.append(body.is_active)
    if body.password is not None:
        updates.append("password_hash = %s")
        params.append(hash_password(body.password))

    if not updates:
        raise HTTPException(status_code=400, detail="Güncellenecek alan belirtilmedi.")

    params.append(user_id)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                UPDATE users
                SET {", ".join(updates)}
                WHERE id = %s
                RETURNING id, full_name, email, role, is_active, created_at
                """,
                params,
            )
            updated = cur.fetchone()
        conn.commit()

    if not updated:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    return updated


@app.delete("/api/users/{user_id}")
def delete_user(user_id: int, admin: dict[str, Any] = Depends(require_admin)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="Kendi hesabınızı silemezsiniz.")

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM users WHERE id = %s RETURNING id", (user_id,))
            deleted = cur.fetchone()
        conn.commit()

    if not deleted:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    return {"message": "Kullanıcı silindi."}


# ---------------------------------------------------------------------------
# Özet İstatistikler ve Yaklaşan Hatırlatmalar
# ---------------------------------------------------------------------------
@app.get("/api/stats")
def get_stats(_user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE deleted_at IS NULL) AS total,
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'lead') AS lead_count,
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'active') AS active_count,
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'vip') AS vip_count,
                    COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'inactive') AS inactive_count,
                    COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) AS archived_count
                FROM customers
                """
            )
            counts = cur.fetchone()

            cur.execute(
                """
                SELECT
                    n.id, n.customer_id, c.full_name AS customer_name, c.company AS customer_company,
                    n.note_type, n.content, n.remind_at, n.is_done
                FROM customer_notes n
                JOIN customers c ON c.id = n.customer_id
                WHERE c.deleted_at IS NULL
                  AND n.remind_at IS NOT NULL
                  AND n.is_done = FALSE
                ORDER BY n.remind_at ASC
                LIMIT 15
                """
            )
            reminders = cur.fetchall()

            cur.execute(
                """
                SELECT DISTINCT city
                FROM customers
                WHERE deleted_at IS NULL AND city <> ''
                ORDER BY city ASC
                """
            )
            cities = [r["city"] for r in cur.fetchall()]

    return {
        "counts": counts,
        "upcoming_reminders": reminders,
        "cities": cities,
    }


# ---------------------------------------------------------------------------
# Etiketler (Tags)
# ---------------------------------------------------------------------------
@app.get("/api/tags")
def list_tags(_user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    t.id, t.name, t.color, t.created_at,
                    COUNT(c.id) AS customer_count
                FROM tags t
                LEFT JOIN customer_tags ct ON ct.tag_id = t.id
                LEFT JOIN customers c ON c.id = ct.customer_id AND c.deleted_at IS NULL
                GROUP BY t.id
                ORDER BY t.name ASC
                """
            )
            return cur.fetchall()


@app.post("/api/tags", status_code=status.HTTP_201_CREATED)
def create_tag(body: TagCreate, _user: dict[str, Any] = Depends(get_current_user)):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO tags (name, color)
                    VALUES (%s, %s)
                    RETURNING id, name, color, created_at
                    """,
                    (body.name.strip(), body.color),
                )
                created = cur.fetchone()
            conn.commit()
        return created
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(status_code=409, detail="Bu isimde bir etiket zaten mevcut.") from exc


@app.delete("/api/tags/{tag_id}")
def delete_tag(tag_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM tags WHERE id = %s RETURNING id", (tag_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Etiket bulunamadı.")
    return {"message": "Etiket silindi."}


# ---------------------------------------------------------------------------
# Müşteriler — CSV Dışa / İçe Aktarma (/{customer_id} öncesinde tanımlanmalı)
# ---------------------------------------------------------------------------
@app.get("/api/customers/export/csv")
def export_customers_csv(
    q: str = Query(default=""),
    status_filter: str = Query(default="", alias="status"),
    tag_id: int | None = Query(default=None),
    city: str = Query(default=""),
    archived: bool = Query(default=False),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_customer_filters(q, status_filter, tag_id, city, archived)

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    c.id, c.full_name, c.company, c.email, c.phone, c.city, c.address,
                    c.status, c.custom_fields, c.created_at,
                    COALESCE(
                        (
                            SELECT string_agg(t.name, ', ' ORDER BY t.name)
                            FROM customer_tags ct
                            JOIN tags t ON t.id = ct.tag_id
                            WHERE ct.customer_id = c.id
                        ),
                        ''
                    ) AS tag_names
                FROM customers c
                WHERE {" AND ".join(where_clauses)}
                ORDER BY c.updated_at DESC
                """,
                params,
            )
            rows = cur.fetchall()

    # Tüm özel alan anahtarlarını topla
    custom_keys: list[str] = []
    seen_keys: set[str] = set()
    for row in rows:
        cf = row.get("custom_fields") or {}
        if isinstance(cf, dict):
            for key in cf.keys():
                if key not in seen_keys:
                    seen_keys.add(key)
                    custom_keys.append(key)

    output = io.StringIO()
    # UTF-8 BOM: Excel'de Türkçe karakterlerin doğru görünmesi için
    output.write("\ufeff")
    writer = csv.writer(output)

    headers = [
        "ID",
        "Ad Soyad",
        "Şirket",
        "E-posta",
        "Telefon",
        "Şehir",
        "Adres",
        "Durum",
        "Etiketler",
        *custom_keys,
        "Kayıt Tarihi",
    ]
    writer.writerow(headers)

    for row in rows:
        cf = row.get("custom_fields") or {}
        writer.writerow(
            [
                row["id"],
                row["full_name"],
                row["company"],
                row["email"],
                row["phone"],
                row["city"],
                row["address"],
                row["status"],
                row["tag_names"],
                *[cf.get(k, "") for k in custom_keys],
                row["created_at"].strftime("%Y-%m-%d %H:%M") if row["created_at"] else "",
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="musteriler.csv"'},
    )


@app.post("/api/customers/import/csv")
async def import_customers_csv(
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(get_current_user),
):
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Yüklenen dosya boş.")

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")

    # Ayırıcıyı otomatik algıla (, veya ;)
    sample = text[:2048]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)

    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV başlık satırı okunamadı.")

    header_map = {
        "ad soyad": "full_name",
        "ad": "full_name",
        "isim": "full_name",
        "full_name": "full_name",
        "name": "full_name",
        "şirket": "company",
        "sirket": "company",
        "firma": "company",
        "company": "company",
        "e-posta": "email",
        "eposta": "email",
        "email": "email",
        "mail": "email",
        "telefon": "phone",
        "tel": "phone",
        "phone": "phone",
        "şehir": "city",
        "sehir": "city",
        "il": "city",
        "city": "city",
        "adres": "address",
        "address": "address",
        "durum": "status",
        "status": "status",
    }
    valid_statuses = {"lead", "active", "vip", "inactive"}
    status_aliases = {
        "potansiyel": "lead",
        "aday": "lead",
        "aktif": "active",
        "pasif": "inactive",
        "vip": "vip",
    }

    imported = 0
    skipped = 0

    with get_conn() as conn:
        with conn.cursor() as cur:
            for row in reader:
                data: dict[str, str] = {
                    "full_name": "",
                    "company": "",
                    "email": "",
                    "phone": "",
                    "city": "",
                    "address": "",
                    "status": "active",
                }
                custom: dict[str, str] = {}

                for raw_key, raw_val in row.items():
                    if raw_key is None:
                        continue
                    key_clean = raw_key.strip()
                    val_clean = (raw_val or "").strip()
                    if not key_clean or not val_clean:
                        continue

                    normalized = key_clean.lower()
                    if normalized in ("id", "kayıt tarihi", "kayit tarihi", "etiketler"):
                        continue

                    mapped = header_map.get(normalized)
                    if mapped:
                        data[mapped] = val_clean
                    else:
                        custom[key_clean] = val_clean

                if not data["full_name"]:
                    skipped += 1
                    continue

                raw_status = data["status"].lower()
                resolved_status = status_aliases.get(raw_status, raw_status)
                if resolved_status not in valid_statuses:
                    resolved_status = "active"

                cur.execute(
                    """
                    INSERT INTO customers (
                        full_name, company, email, phone, city, address,
                        status, custom_fields, created_by
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        data["full_name"],
                        data["company"],
                        data["email"],
                        data["phone"],
                        data["city"],
                        data["address"],
                        resolved_status,
                        Jsonb(custom),
                        user["id"],
                    ),
                )
                imported += 1
        conn.commit()

    return {
        "imported": imported,
        "skipped": skipped,
        "message": f"{imported} müşteri başarıyla içe aktarıldı.",
    }


# ---------------------------------------------------------------------------
# Müşteriler (CRUD + Arama + Filtreleme + Arşiv/Geri Yükleme)
# ---------------------------------------------------------------------------
def _build_customer_filters(
    q: str,
    status_filter: str,
    tag_id: int | None,
    city: str,
    archived: bool,
) -> tuple[list[str], list[Any]]:
    where_clauses: list[str] = []
    params: list[Any] = []

    if archived:
        where_clauses.append("c.deleted_at IS NOT NULL")
    else:
        where_clauses.append("c.deleted_at IS NULL")

    if q.strip():
        pattern = f"%{q.strip()}%"
        where_clauses.append(
            """
            (
                c.full_name ILIKE %s OR
                c.company ILIKE %s OR
                c.email ILIKE %s OR
                c.phone ILIKE %s OR
                c.city ILIKE %s OR
                c.address ILIKE %s OR
                c.custom_fields::text ILIKE %s
            )
            """
        )
        params.extend([pattern] * 7)

    if status_filter.strip() in ("lead", "active", "vip", "inactive"):
        where_clauses.append("c.status = %s")
        params.append(status_filter.strip())

    if city.strip():
        where_clauses.append("c.city ILIKE %s")
        params.append(city.strip())

    if tag_id is not None:
        where_clauses.append(
            "EXISTS (SELECT 1 FROM customer_tags ct WHERE ct.customer_id = c.id AND ct.tag_id = %s)"
        )
        params.append(tag_id)

    return where_clauses, params


@app.get("/api/customers")
def list_customers(
    q: str = Query(default=""),
    status_filter: str = Query(default="", alias="status"),
    tag_id: int | None = Query(default=None),
    city: str = Query(default=""),
    archived: bool = Query(default=False),
    sort: str = Query(default="updated_desc"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_customer_filters(q, status_filter, tag_id, city, archived)
    where_sql = " AND ".join(where_clauses)

    sort_map = {
        "updated_desc": "c.updated_at DESC, c.id DESC",
        "created_desc": "c.created_at DESC, c.id DESC",
        "name_asc": "c.full_name ASC, c.id ASC",
        "name_desc": "c.full_name DESC, c.id DESC",
        "company_asc": "c.company ASC, c.full_name ASC",
    }
    order_sql = sort_map.get(sort, sort_map["updated_desc"])

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(f"SELECT COUNT(*) AS total FROM customers c WHERE {where_sql}", params)
            total = cur.fetchone()["total"]

            cur.execute(
                f"""
                SELECT
                    c.id, c.full_name, c.company, c.email, c.phone, c.city, c.address,
                    c.status, c.custom_fields, c.deleted_at, c.created_at, c.updated_at,
                    COALESCE(
                        (
                            SELECT json_agg(
                                json_build_object('id', t.id, 'name', t.name, 'color', t.color)
                                ORDER BY t.name
                            )
                            FROM customer_tags ct
                            JOIN tags t ON t.id = ct.tag_id
                            WHERE ct.customer_id = c.id
                        ),
                        '[]'::json
                    ) AS tags,
                    (
                        SELECT COUNT(*)
                        FROM customer_notes n
                        WHERE n.customer_id = c.id
                    ) AS notes_count,
                    (
                        SELECT COUNT(*)
                        FROM customer_notes n
                        WHERE n.customer_id = c.id
                          AND n.remind_at IS NOT NULL
                          AND n.is_done = FALSE
                    ) AS pending_reminders
                FROM customers c
                WHERE {where_sql}
                ORDER BY {order_sql}
                LIMIT %s OFFSET %s
                """,
                [*params, limit, offset],
            )
            items = cur.fetchall()

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/customers", status_code=status.HTTP_201_CREATED)
def create_customer(
    body: CustomerCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    custom_fields = _clean_custom_fields(body.custom_fields)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO customers (
                    full_name, company, email, phone, city, address,
                    status, custom_fields, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    body.full_name,
                    body.company,
                    body.email,
                    body.phone,
                    body.city,
                    body.address,
                    body.status,
                    Jsonb(custom_fields),
                    user["id"],
                ),
            )
            customer_id = cur.fetchone()["id"]

            for tid in set(body.tag_ids):
                cur.execute(
                    """
                    INSERT INTO customer_tags (customer_id, tag_id)
                    SELECT %s, id FROM tags WHERE id = %s
                    ON CONFLICT DO NOTHING
                    """,
                    (customer_id, tid),
                )
        conn.commit()
        return _fetch_customer_full(conn, customer_id)


@app.get("/api/customers/{customer_id}")
def get_customer(customer_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        customer = _fetch_customer_full(conn, customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")
    return customer


@app.put("/api/customers/{customer_id}")
def update_customer(
    customer_id: int,
    body: CustomerUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    updates: list[str] = []
    params: list[Any] = []

    text_fields = ("full_name", "company", "email", "phone", "city", "address")
    for field in text_fields:
        val = getattr(body, field)
        if val is not None:
            updates.append(f"{field} = %s")
            params.append(val.strip())

    if body.status is not None:
        updates.append("status = %s")
        params.append(body.status)

    if body.custom_fields is not None:
        updates.append("custom_fields = %s")
        params.append(Jsonb(_clean_custom_fields(body.custom_fields)))

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM customers WHERE id = %s", (customer_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

            if updates:
                params.append(customer_id)
                cur.execute(
                    f"UPDATE customers SET {', '.join(updates)} WHERE id = %s",
                    params,
                )

            if body.tag_ids is not None:
                cur.execute("DELETE FROM customer_tags WHERE customer_id = %s", (customer_id,))
                for tid in set(body.tag_ids):
                    cur.execute(
                        """
                        INSERT INTO customer_tags (customer_id, tag_id)
                        SELECT %s, id FROM tags WHERE id = %s
                        ON CONFLICT DO NOTHING
                        """,
                        (customer_id, tid),
                    )
        conn.commit()
        return _fetch_customer_full(conn, customer_id)


@app.delete("/api/customers/{customer_id}")
def delete_customer(
    customer_id: int,
    permanent: bool = Query(default=False),
    _user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if permanent:
                cur.execute("DELETE FROM customers WHERE id = %s RETURNING id", (customer_id,))
            else:
                cur.execute(
                    """
                    UPDATE customers
                    SET deleted_at = NOW()
                    WHERE id = %s AND deleted_at IS NULL
                    RETURNING id
                    """,
                    (customer_id,),
                )
            row = cur.fetchone()
        conn.commit()

    if not row:
        raise HTTPException(status_code=404, detail="Müşteri bulunamadı veya zaten arşivde.")

    return {"message": "Müşteri kalıcı olarak silindi." if permanent else "Müşteri arşive taşındı."}


@app.post("/api/customers/{customer_id}/restore")
def restore_customer(customer_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE customers
                SET deleted_at = NULL
                WHERE id = %s AND deleted_at IS NOT NULL
                RETURNING id
                """,
                (customer_id,),
            )
            row = cur.fetchone()
        conn.commit()
        if not row:
            raise HTTPException(status_code=404, detail="Arşivde bu müşteri bulunamadı.")
        return _fetch_customer_full(conn, customer_id)


# ---------------------------------------------------------------------------
# Görüşme Notları ve Hatırlatmalar
# ---------------------------------------------------------------------------
@app.post("/api/customers/{customer_id}/notes", status_code=status.HTTP_201_CREATED)
def add_note(
    customer_id: int,
    body: NoteCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM customers WHERE id = %s", (customer_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Müşteri bulunamadı.")

            cur.execute(
                """
                INSERT INTO customer_notes (customer_id, author_id, note_type, content, remind_at)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, customer_id, author_id, note_type, content, remind_at, is_done, created_at
                """,
                (customer_id, user["id"], body.note_type, body.content.strip(), body.remind_at),
            )
            note = cur.fetchone()
            note["author_name"] = user["full_name"]
        conn.commit()
    return note


@app.patch("/api/notes/{note_id}")
def update_note(
    note_id: int,
    body: NoteUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    updates: list[str] = []
    params: list[Any] = []
    if body.content is not None:
        updates.append("content = %s")
        params.append(body.content.strip())
    if body.note_type is not None:
        updates.append("note_type = %s")
        params.append(body.note_type)
    if body.remind_at is not None:
        updates.append("remind_at = %s")
        params.append(body.remind_at)
    if body.is_done is not None:
        updates.append("is_done = %s")
        params.append(body.is_done)

    if not updates:
        raise HTTPException(status_code=400, detail="Güncellenecek alan yok.")

    params.append(note_id)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                UPDATE customer_notes
                SET {", ".join(updates)}
                WHERE id = %s
                RETURNING id, customer_id, author_id, note_type, content, remind_at, is_done, created_at
                """,
                params,
            )
            updated = cur.fetchone()
        conn.commit()
    if not updated:
        raise HTTPException(status_code=404, detail="Not bulunamadı.")
    return updated


@app.delete("/api/notes/{note_id}")
def delete_note(note_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM customer_notes WHERE id = %s RETURNING id", (note_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Not bulunamadı.")
    return {"message": "Not silindi."}


# ---------------------------------------------------------------------------
# Web Arayüzü (SPA Giriş Noktası)
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
def serve_index():
    index_path = STATIC_DIR / "index.html"
    if not index_path.exists():
        return {"message": "Müşteri CRM API çalışıyor. Web arayüzü dosyaları bekleniyor."}
    return FileResponse(str(index_path))
