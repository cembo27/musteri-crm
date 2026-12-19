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
    MaterialCategoryCreate,
    MaterialCategoryUpdate,
    NoteCreate,
    NoteUpdate,
    ProductCategoryCreate,
    ProductCategoryUpdate,
    ProductStockActionCreate,
    RawMaterialCreate,
    RawMaterialUpdate,
    SalesProductCreate,
    SalesProductUpdate,
    SoapBatchCreate,
    StockMovementCreate,
    TagCreate,
    UserCreate,
    UserUpdate,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).resolve().parent / "static"

DEFAULT_MATERIAL_CATEGORY_TREE: list[dict[str, Any]] = [
    {
        "name": "Ham Maddeler",
        "kind": "general",
        "color": "#0f766e",
        "sort_order": 100,
        "children": [
            {
                "name": "Yağlar",
                "kind": "oil",
                "color": "#d97706",
                "sort_order": 10,
                "children": [
                    {"name": "Sıvı Yağlar", "kind": "oil", "color": "#d97706", "sort_order": 10},
                    {"name": "Katı Yağlar", "kind": "oil", "color": "#b45309", "sort_order": 20},
                    {"name": "Uçucu (Aromatik) Yağlar", "kind": "fragrance", "color": "#0284c7", "sort_order": 30},
                    {"name": "Mumlar", "kind": "oil", "color": "#ca8a04", "sort_order": 40},
                ],
            },
            {
                "name": "Esanslar",
                "kind": "fragrance",
                "color": "#0284c7",
                "sort_order": 20,
                "children": [
                    {"name": "Doğal Sabun Esansları", "kind": "fragrance", "color": "#0284c7", "sort_order": 10},
                    {"name": "Sabun Parfümleri", "kind": "fragrance", "color": "#0369a1", "sort_order": 20},
                    {"name": "Lüks Sabun Parfümleri", "kind": "fragrance", "color": "#1d4ed8", "sort_order": 30},
                ],
            },
            {
                "name": "Renklendiriciler",
                "kind": "additive",
                "color": "#e11d48",
                "sort_order": 30,
                "children": [
                    {"name": "Mikalar", "kind": "additive", "color": "#e11d48", "sort_order": 10},
                    {"name": "Neon Pigmentler", "kind": "additive", "color": "#ea580c", "sort_order": 20},
                    {"name": "Sıvı Renklendiriciler", "kind": "additive", "color": "#be123c", "sort_order": 30},
                    {"name": "Diğer", "kind": "additive", "color": "#f43f5e", "sort_order": 40},
                ],
            },
            {
                "name": "Bitkisel Doğal Aktifler",
                "kind": "additive",
                "color": "#16a34a",
                "sort_order": 40,
                "children": [
                    {"name": "Bitki Tozları", "kind": "additive", "color": "#16a34a", "sort_order": 10},
                    {"name": "Bitki Ekstraktları", "kind": "additive", "color": "#15803d", "sort_order": 20},
                    {"name": "Bitki Sütleri", "kind": "additive", "color": "#059669", "sort_order": 30},
                    {"name": "Bitki Jelleri", "kind": "additive", "color": "#0d9488", "sort_order": 40},
                ],
            },
            {
                "name": "Hayvansal Doğal Aktifler",
                "kind": "additive",
                "color": "#a16207",
                "sort_order": 50,
                "children": [
                    {"name": "Hayvansal Jeller", "kind": "additive", "color": "#a16207", "sort_order": 10},
                    {"name": "Hayvansal Sütler", "kind": "additive", "color": "#854d0e", "sort_order": 20},
                    {"name": "Hayvansal Kremalar", "kind": "additive", "color": "#92400e", "sort_order": 30},
                ],
            },
            {
                "name": "Sentetik Aktifler",
                "kind": "additive",
                "color": "#0891b2",
                "sort_order": 60,
                "children": [
                    {"name": "Asitler", "kind": "additive", "color": "#0891b2", "sort_order": 10},
                    {"name": "Vitaminler", "kind": "additive", "color": "#0e7490", "sort_order": 20},
                    {"name": "Jeller", "kind": "additive", "color": "#0284c7", "sort_order": 30},
                    {"name": "Mineraller", "kind": "additive", "color": "#0369a1", "sort_order": 40},
                ],
            },
            {
                "name": "Mineraller",
                "kind": "additive",
                "color": "#475569",
                "sort_order": 70,
                "children": [
                    {"name": "Jel Mineraller", "kind": "additive", "color": "#475569", "sort_order": 10},
                    {"name": "Kristal Mineraller", "kind": "additive", "color": "#334155", "sort_order": 20},
                    {"name": "Diğer", "kind": "additive", "color": "#64748b", "sort_order": 30},
                ],
            },
            {
                "name": "Diğer",
                "kind": "general",
                "color": "#64748b",
                "sort_order": 80,
            },
        ],
    },
    {
        "name": "Ambalajlar",
        "kind": "packaging",
        "color": "#57534e",
        "sort_order": 200,
        "children": [
            {"name": "Etiketler", "kind": "packaging", "color": "#57534e", "sort_order": 10},
            {"name": "Karton Ambalajlar", "kind": "packaging", "color": "#78716c", "sort_order": 20},
            {"name": "Plastik Ambalajlar", "kind": "packaging", "color": "#64748b", "sort_order": 30},
            {"name": "Cam Ambalajlar", "kind": "packaging", "color": "#475569", "sort_order": 40},
        ],
    },
]

LEGACY_CATEGORY_MIGRATION_MAP: dict[str, str] = {
    "yağlar": "Ham Maddeler > Yağlar",
    "esans & uçucu yağlar": "Ham Maddeler > Esanslar",
    "killer & renklendiriciler": "Ham Maddeler > Renklendiriciler",
    "bitkisel katkılar": "Ham Maddeler > Bitkisel Doğal Aktifler",
    "ambalaj & etiket": "Ambalajlar",
    "kostik / alkali": "Ham Maddeler > Diğer",
}

CATEGORY_TREE_CTE = """
WITH RECURSIVE cat_tree AS (
    SELECT
        id, parent_id, name, kind, color, sort_order, created_at,
        0 AS depth,
        name AS full_path,
        ''::text AS parent_name,
        id AS root_id,
        name AS root_name,
        ARRAY[sort_order, id] AS order_path,
        ARRAY[id] AS id_path
    FROM material_categories
    WHERE parent_id IS NULL

    UNION ALL

    SELECT
        c.id, c.parent_id, c.name, c.kind, c.color, c.sort_order, c.created_at,
        ct.depth + 1 AS depth,
        ct.full_path || ' > ' || c.name AS full_path,
        ct.name AS parent_name,
        ct.root_id,
        ct.root_name,
        ct.order_path || ARRAY[c.sort_order, c.id] AS order_path,
        ct.id_path || c.id AS id_path
    FROM material_categories c
    JOIN cat_tree ct ON c.parent_id = ct.id
)
"""


def _seed_category_node(cur: Any, node: dict[str, Any], parent_id: int | None) -> int:
    cur.execute(
        """
        SELECT id FROM material_categories
        WHERE COALESCE(parent_id, 0) = COALESCE(%s, 0) AND LOWER(name) = LOWER(%s)
        """,
        (parent_id, node["name"]),
    )
    row = cur.fetchone()
    if row:
        cat_id = row["id"]
    else:
        cur.execute(
            """
            INSERT INTO material_categories (parent_id, name, kind, color, sort_order)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
            """,
            (parent_id, node["name"], node["kind"], node["color"], node["sort_order"]),
        )
        cat_id = cur.fetchone()["id"]
    for child in node.get("children", []):
        _seed_category_node(cur, child, cat_id)
    return cat_id


def ensure_default_material_categories() -> None:
    """Ham Maddeler ve Ambalajlar hiyerarşik kategori ağacını oluşturur ve eski düz kategorileri taşır."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_cnt,
                    COUNT(*) FILTER (WHERE parent_id IS NOT NULL) AS child_cnt,
                    COUNT(*) FILTER (WHERE parent_id IS NULL AND LOWER(name) = 'ham maddeler') AS hm_cnt
                FROM material_categories
                """
            )
            stats = cur.fetchone()
            if not stats or stats["total_cnt"] == 0 or (stats["child_cnt"] == 0 and stats["hm_cnt"] == 0):
                for root_node in DEFAULT_MATERIAL_CATEGORY_TREE:
                    _seed_category_node(cur, root_node, None)

                # Eski düz kategori kullanan mevcut ham maddeleri yeni hiyerarşiye bağla
                cur.execute(f"{CATEGORY_TREE_CTE} SELECT id, full_path FROM cat_tree")
                path_map = {r["full_path"].lower(): (r["id"], r["full_path"]) for r in cur.fetchall()}

                for old_lower, target_path in LEGACY_CATEGORY_MIGRATION_MAP.items():
                    target = path_map.get(target_path.lower())
                    if target:
                        cur.execute(
                            """
                            UPDATE raw_materials
                            SET category_id = %s, category = %s
                            WHERE category_id IS NULL AND LOWER(category) = %s
                            """,
                            (target[0], target[1], old_lower),
                        )

                # Eski varsayılan düz kök satırlarını temizle (kullanıcının kendi özel kategorileri kalır)
                cur.execute(
                    """
                    DELETE FROM material_categories
                    WHERE parent_id IS NULL AND LOWER(name) = ANY(%s)
                    """,
                    (list(LEGACY_CATEGORY_MIGRATION_MAP.keys()),),
                )
                conn.commit()


def ensure_initial_rm_list() -> None:
    """RM_LIST.xlsx ham madde ve ambalaj kataloğunu veritabanına tek seferlik idempotent olarak aktarır."""
    seed_key = "rm_list_xlsx_v1"
    seed_file = Path(__file__).resolve().parent.parent / "db" / "rm_list_seed.json"
    if not seed_file.exists():
        return

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM seed_history WHERE seed_key = %s", (seed_key,))
            if cur.fetchone():
                return

            items = json.loads(seed_file.read_text(encoding="utf-8"))
            cur.execute(f"{CATEGORY_TREE_CTE} SELECT id, full_path FROM cat_tree")
            path_map = {r["full_path"].lower(): (r["id"], r["full_path"]) for r in cur.fetchall()}

            cur.execute("SELECT LOWER(sku) AS sku_l, LOWER(name) AS name_l FROM raw_materials")
            existing_pairs = {(r["sku_l"], r["name_l"]) for r in cur.fetchall()}

            inserted = 0
            for item in items:
                sku = str(item.get("sku") or "").strip()
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                if (sku.lower(), name.lower()) in existing_pairs:
                    continue

                cat_key = str(item.get("category_path") or "").strip().lower()
                cat_match = path_map.get(cat_key)
                cat_id = cat_match[0] if cat_match else None
                cat_path = cat_match[1] if cat_match else str(item.get("category_path") or "").strip()
                qty = float(item.get("quantity") or 0)
                unit = str(item.get("unit") or "kg").strip() or "kg"
                unit_cost = float(item.get("unit_cost") or 0)
                min_stock = float(item.get("min_stock") or 0)
                custom_fields = item.get("custom_fields") or {}

                cur.execute(
                    """
                    INSERT INTO raw_materials (
                        name, sku, category, category_id, unit, quantity, min_stock,
                        unit_cost, supplier, location, notes, custom_fields
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, '', '', '', %s)
                    RETURNING id
                    """,
                    (
                        name,
                        sku,
                        cat_path,
                        cat_id,
                        unit,
                        qty,
                        min_stock,
                        unit_cost,
                        Jsonb(custom_fields),
                    ),
                )
                mid = cur.fetchone()["id"]
                if qty > 0:
                    cur.execute(
                        """
                        INSERT INTO stock_movements (
                            material_id, movement_type, quantity, previous_qty, new_qty, note
                        )
                        VALUES (%s, 'in', %s, 0, %s, %s)
                        """,
                        (mid, qty, qty, "RM_LIST.xlsx açılış aktarımı"),
                    )
                existing_pairs.add((sku.lower(), name.lower()))
                inserted += 1

            cur.execute(
                "INSERT INTO seed_history (seed_key) VALUES (%s) ON CONFLICT (seed_key) DO NOTHING",
                (seed_key,),
            )
            conn.commit()
            logger.info("RM_LIST.xlsx kataloğu yüklendi: %d ham madde/ambalaj eklendi.", inserted)


DEFAULT_PRODUCT_CATEGORY_TREE: list[dict[str, Any]] = [
    {
        "name": "Sabunlar",
        "color": "#0f766e",
        "sort_order": 100,
        "children": [
            {
                "name": "Katı Sabunlar",
                "color": "#0f766e",
                "sort_order": 10,
                "children": [
                    {
                        "name": "Vücut Bakım Sabunları",
                        "color": "#0d9488",
                        "sort_order": 10,
                        "children": [
                            {"name": "4 Mevsim Duş Sabunları", "color": "#0284c7", "sort_order": 10},
                            {"name": "İlkbahar Sabun Serisi", "color": "#16a34a", "sort_order": 20},
                            {"name": "Yaz Sabun Serisi", "color": "#d97706", "sort_order": 30},
                            {"name": "Kış Sabun Serisi", "color": "#334155", "sort_order": 40},
                            {"name": "Sonbahar Sabun Serisi", "color": "#b45309", "sort_order": 50},
                            {
                                "name": "Özel Günler Sabun Serisi (Sevgililer, Anneler Günü, Yılbaşı)",
                                "color": "#e11d48",
                                "sort_order": 60,
                            },
                            {"name": "Gezegen (Küre) Sabun Serisi", "color": "#0369a1", "sort_order": 70},
                        ],
                    }
                ],
            },
            {
                "name": "Sıvı Sabunlar",
                "color": "#0891b2",
                "sort_order": 20,
            },
        ],
    },
    {
        "name": "Şampuanlar",
        "color": "#0284c7",
        "sort_order": 200,
        "children": [
            {"name": "Katı Şampuanlar", "color": "#0284c7", "sort_order": 10},
            {"name": "Sıvı Şampuanlar", "color": "#0369a1", "sort_order": 20},
        ],
    },
    {
        "name": "Yağlar, Balmlar",
        "color": "#d97706",
        "sort_order": 300,
        "children": [
            {"name": "Vücut Yağları", "color": "#d97706", "sort_order": 10},
            {"name": "Saç Bakım Yağları", "color": "#b45309", "sort_order": 20},
            {"name": "Vücut Bakım Balmları", "color": "#ca8a04", "sort_order": 30},
            {"name": "Vücut Bakım Butterları", "color": "#a16207", "sort_order": 40},
            {"name": "Dudak Bakım Balmları", "color": "#ea580c", "sort_order": 50},
        ],
    },
    {
        "name": "Renkli Doğal Kozmetik",
        "color": "#e11d48",
        "sort_order": 400,
        "children": [
            {"name": "Renkli Dudak Balmları", "color": "#e11d48", "sort_order": 10},
            {"name": "Renkli Yanak, Dudak Balmları", "color": "#be123c", "sort_order": 20},
        ],
    },
    {
        "name": "Mistler ve Parfümler",
        "color": "#059669",
        "sort_order": 500,
        "children": [
            {"name": "Body Mist", "color": "#0d9488", "sort_order": 10},
            {"name": "Hair Mist", "color": "#059669", "sort_order": 20},
        ],
    },
]

PRODUCT_CATEGORY_TREE_CTE = """
WITH RECURSIVE pcat_tree AS (
    SELECT
        id, parent_id, name, color, sort_order, created_at,
        0 AS depth,
        name AS full_path,
        ''::text AS parent_name,
        id AS root_id,
        name AS root_name,
        ARRAY[sort_order, id] AS order_path,
        ARRAY[id] AS id_path
    FROM product_categories
    WHERE parent_id IS NULL

    UNION ALL

    SELECT
        c.id, c.parent_id, c.name, c.color, c.sort_order, c.created_at,
        pt.depth + 1 AS depth,
        pt.full_path || ' > ' || c.name AS full_path,
        pt.name AS parent_name,
        pt.root_id,
        pt.root_name,
        pt.order_path || ARRAY[c.sort_order, c.id] AS order_path,
        pt.id_path || c.id AS id_path
    FROM product_categories c
    JOIN pcat_tree pt ON c.parent_id = pt.id
)
"""


def _seed_product_category_node(cur: Any, node: dict[str, Any], parent_id: int | None) -> int:
    cur.execute(
        """
        SELECT id FROM product_categories
        WHERE COALESCE(parent_id, 0) = COALESCE(%s, 0) AND LOWER(name) = LOWER(%s)
        """,
        (parent_id, node["name"]),
    )
    row = cur.fetchone()
    if row:
        cat_id = row["id"]
    else:
        cur.execute(
            """
            INSERT INTO product_categories (parent_id, name, color, sort_order)
            VALUES (%s, %s, %s, %s)
            RETURNING id
            """,
            (parent_id, node["name"], node["color"], node["sort_order"]),
        )
        cat_id = cur.fetchone()["id"]
    for child in node.get("children", []):
        _seed_product_category_node(cur, child, cat_id)
    return cat_id


def ensure_default_product_categories() -> None:
    """Satış Ürünleri için 4 seviyeli varsayılan kategori ağacını tek seferlik oluşturur."""
    seed_key = "product_categories_v1"
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM seed_history WHERE seed_key = %s", (seed_key,))
            already_seeded = cur.fetchone() is not None
            cur.execute("SELECT COUNT(*) AS cnt FROM product_categories")
            cnt = cur.fetchone()["cnt"]
            if cnt == 0 and not already_seeded:
                for root_node in DEFAULT_PRODUCT_CATEGORY_TREE:
                    _seed_product_category_node(cur, root_node, None)
                cur.execute(
                    "INSERT INTO seed_history (seed_key) VALUES (%s) ON CONFLICT (seed_key) DO NOTHING",
                    (seed_key,),
                )
                conn.commit()
                logger.info("Satış Ürünleri varsayılan kategorileri oluşturuldu.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_pool()
    run_migrations()
    ensure_initial_admin()
    ensure_default_material_categories()
    ensure_initial_rm_list()
    ensure_default_product_categories()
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
# Ana Sayfa Genel Bakış (Müşteriler + Ham Madde Stok Özeti)
# ---------------------------------------------------------------------------
def _serialize_material(row: dict[str, Any]) -> dict[str, Any]:
    qty = float(row.get("quantity") or 0)
    min_s = float(row.get("min_stock") or 0)
    cost = float(row.get("unit_cost") or 0)
    if qty <= 0:
        stock_status = "out"
    elif min_s > 0 and qty <= min_s:
        stock_status = "low"
    else:
        stock_status = "ok"
    return {
        **row,
        "quantity": round(qty, 3),
        "min_stock": round(min_s, 3),
        "unit_cost": round(cost, 2),
        "total_value": round(qty * cost, 2),
        "stock_status": stock_status,
    }


def _serialize_movement(row: dict[str, Any]) -> dict[str, Any]:
    return {
        **row,
        "quantity": round(float(row.get("quantity") or 0), 3),
        "previous_qty": round(float(row.get("previous_qty") or 0), 3),
        "new_qty": round(float(row.get("new_qty") or 0), 3),
    }


@app.get("/api/overview")
def get_overview(_user: dict[str, Any] = Depends(get_current_user)):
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
            customer_counts = cur.fetchone()

            cur.execute(
                """
                SELECT id, full_name, company, status, city, updated_at
                FROM customers
                WHERE deleted_at IS NULL
                ORDER BY updated_at DESC
                LIMIT 5
                """
            )
            recent_customers = cur.fetchall()

            cur.execute(
                """
                SELECT
                    n.id, n.customer_id, c.full_name AS customer_name,
                    n.note_type, n.content, n.remind_at
                FROM customer_notes n
                JOIN customers c ON c.id = n.customer_id
                WHERE c.deleted_at IS NULL
                  AND n.remind_at IS NOT NULL
                  AND n.is_done = FALSE
                ORDER BY n.remind_at ASC
                LIMIT 5
                """
            )
            upcoming_reminders = cur.fetchall()

            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_materials,
                    COUNT(*) FILTER (WHERE quantity <= 0) AS out_of_stock_count,
                    COUNT(*) FILTER (WHERE quantity > 0 AND min_stock > 0 AND quantity <= min_stock) AS low_stock_count,
                    COALESCE(SUM(quantity * unit_cost), 0) AS total_value
                FROM raw_materials
                """
            )
            inv_row = cur.fetchone()
            inventory_counts = {
                "total_materials": inv_row["total_materials"],
                "out_of_stock_count": inv_row["out_of_stock_count"],
                "low_stock_count": inv_row["low_stock_count"],
                "critical_total": inv_row["out_of_stock_count"] + inv_row["low_stock_count"],
                "total_value": round(float(inv_row["total_value"] or 0), 2),
            }

            cur.execute(
                """
                SELECT
                    id, name, sku, category, unit, quantity, min_stock, unit_cost,
                    supplier, location, notes, custom_fields, created_at, updated_at
                FROM raw_materials
                WHERE quantity <= 0 OR (min_stock > 0 AND quantity <= min_stock)
                ORDER BY (quantity <= 0) DESC, (quantity / NULLIF(min_stock, 0)) ASC NULLS FIRST, name ASC
                LIMIT 6
                """
            )
            low_stock_items = [_serialize_material(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    m.id, m.material_id, r.name AS material_name, r.unit AS material_unit,
                    m.movement_type, m.quantity, m.previous_qty, m.new_qty, m.note, m.created_at,
                    COALESCE(u.full_name, 'Sistem') AS author_name
                FROM stock_movements m
                JOIN raw_materials r ON r.id = m.material_id
                LEFT JOIN users u ON u.id = m.created_by
                ORDER BY m.created_at DESC
                LIMIT 6
                """
            )
            recent_movements = [_serialize_movement(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_batches,
                    COALESCE(SUM(bar_count), 0) AS total_bars,
                    COALESCE(SUM(cured_weight_g), 0) AS total_cured_g
                FROM soap_batches
                """
            )
            soap_row = cur.fetchone()
            soap_counts = {
                "total_batches": soap_row["total_batches"],
                "total_bars": int(soap_row["total_bars"] or 0),
                "total_cured_kg": round(float(soap_row["total_cured_g"] or 0) / 1000.0, 2),
            }

            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_products,
                    COALESCE(SUM(stock_qty), 0) AS total_stock_units,
                    COALESCE(SUM(stock_qty * sale_price), 0) AS total_sale_value,
                    COUNT(*) FILTER (WHERE stock_qty <= 0 OR (min_stock > 0 AND stock_qty <= min_stock)) AS critical_total
                FROM sales_products
                """
            )
            prod_row = cur.fetchone()
            product_counts = {
                "total_products": prod_row["total_products"],
                "total_stock_units": round(float(prod_row["total_stock_units"] or 0), 3),
                "total_sale_value": round(float(prod_row["total_sale_value"] or 0), 2),
                "critical_total": prod_row["critical_total"],
            }

    return {
        "customers": {
            "counts": customer_counts,
            "recent": recent_customers,
            "upcoming_reminders": upcoming_reminders,
        },
        "inventory": {
            "counts": inventory_counts,
            "low_stock_items": low_stock_items,
            "recent_movements": recent_movements,
        },
        "soap": {
            "counts": soap_counts,
        },
        "products": {
            "counts": product_counts,
        },
    }


# ---------------------------------------------------------------------------
# Ham Madde Stok Yönetimi (CRUD + Stok Hareketleri + CSV)
# ---------------------------------------------------------------------------
def _fetch_category_tree(cur: Any) -> list[dict[str, Any]]:
    cur.execute(
        f"""
        {CATEGORY_TREE_CTE}
        SELECT
            ct.id, ct.parent_id, ct.name, ct.kind, ct.color, ct.sort_order, ct.created_at,
            ct.depth, ct.full_path, ct.parent_name, ct.root_id, ct.root_name,
            (
                SELECT COUNT(*)
                FROM raw_materials r
                WHERE r.category_id = ct.id
            ) AS direct_material_count,
            (
                SELECT COUNT(*)
                FROM raw_materials r
                JOIN cat_tree child ON child.id = r.category_id
                WHERE ct.id = ANY(child.id_path)
            ) AS material_count
        FROM cat_tree ct
        ORDER BY ct.order_path ASC
        """
    )
    return cur.fetchall()


def _sync_material_category_paths(cur: Any) -> None:
    cur.execute(
        f"""
        {CATEGORY_TREE_CTE}
        UPDATE raw_materials r
        SET category = ct.full_path
        FROM cat_tree ct
        WHERE r.category_id = ct.id
          AND r.category IS DISTINCT FROM ct.full_path
        """
    )


def _resolve_material_category(
    cur: Any, category_id: int | None, category_text: str | None
) -> tuple[int | None, str]:
    if category_id is not None:
        cur.execute(
            f"{CATEGORY_TREE_CTE} SELECT id, full_path FROM cat_tree WHERE id = %s",
            (category_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Seçilen kategori bulunamadı.")
        return row["id"], row["full_path"]

    text = (category_text or "").strip()
    if not text:
        return None, ""

    cur.execute(
        f"{CATEGORY_TREE_CTE} SELECT id, full_path FROM cat_tree WHERE LOWER(full_path) = LOWER(%s) LIMIT 1",
        (text,),
    )
    exact = cur.fetchone()
    if exact:
        return exact["id"], exact["full_path"]

    cur.execute(
        f"{CATEGORY_TREE_CTE} SELECT id, full_path FROM cat_tree WHERE LOWER(name) = LOWER(%s)",
        (text,),
    )
    by_name = cur.fetchall()
    if len(by_name) == 1:
        return by_name[0]["id"], by_name[0]["full_path"]

    return None, text


def _build_material_filters(
    q: str, category: str, category_id: int | None, stock_state: str
) -> tuple[list[str], list[Any]]:
    where_clauses: list[str] = ["TRUE"]
    params: list[Any] = []

    if q.strip():
        pattern = f"%{q.strip()}%"
        where_clauses.append(
            """
            (
                r.name ILIKE %s OR
                r.sku ILIKE %s OR
                r.category ILIKE %s OR
                r.supplier ILIKE %s OR
                r.location ILIKE %s OR
                r.notes ILIKE %s OR
                r.custom_fields::text ILIKE %s
            )
            """
        )
        params.extend([pattern] * 7)

    if category_id is not None:
        where_clauses.append(
            """
            r.category_id IN (
                WITH RECURSIVE desc_cats AS (
                    SELECT id FROM material_categories WHERE id = %s
                    UNION ALL
                    SELECT mc.id FROM material_categories mc
                    JOIN desc_cats dc ON mc.parent_id = dc.id
                )
                SELECT id FROM desc_cats
            )
            """
        )
        params.append(category_id)
    elif category.strip():
        cat_clean = category.strip()
        where_clauses.append("(r.category ILIKE %s OR r.category ILIKE %s)")
        params.extend([cat_clean, f"{cat_clean} > %"])

    st = stock_state.strip()
    if st == "out":
        where_clauses.append("r.quantity <= 0")
    elif st == "low":
        where_clauses.append("(r.quantity <= 0 OR (r.min_stock > 0 AND r.quantity <= r.min_stock))")
    elif st == "ok":
        where_clauses.append("(r.quantity > 0 AND (r.min_stock <= 0 OR r.quantity > r.min_stock))")

    return where_clauses, params


def _fetch_material_full(conn: psycopg.Connection, material_id: int) -> dict[str, Any] | None:
    with conn.cursor() as cur:
        cur.execute(
            f"""
            {CATEGORY_TREE_CTE}
            SELECT
                r.id, r.name, r.sku, r.category, r.category_id, r.unit, r.quantity, r.min_stock,
                r.unit_cost, r.supplier, r.location, r.notes, r.custom_fields,
                r.created_by, r.created_at, r.updated_at,
                COALESCE(ct.name, r.category) AS category_name,
                COALESCE(ct.parent_name, '') AS category_parent_name,
                COALESCE(ct.root_name, '') AS category_root_name,
                COALESCE(ct.full_path, r.category) AS category_path,
                COALESCE(ct.depth, 0) AS category_depth,
                COALESCE(ct.kind, 'general') AS category_kind,
                COALESCE(ct.color, '#0f766e') AS category_color
            FROM raw_materials r
            LEFT JOIN cat_tree ct ON ct.id = r.category_id
            WHERE r.id = %s
            """,
            (material_id,),
        )
        row = cur.fetchone()
        if not row:
            return None

        cur.execute(
            """
            SELECT
                m.id, m.material_id, m.movement_type, m.quantity, m.previous_qty, m.new_qty,
                m.note, m.created_at, COALESCE(u.full_name, 'Sistem') AS author_name
            FROM stock_movements m
            LEFT JOIN users u ON u.id = m.created_by
            WHERE m.material_id = %s
            ORDER BY m.created_at DESC
            LIMIT 50
            """,
            (material_id,),
        )
        movements = [_serialize_movement(m) for m in cur.fetchall()]

    material = _serialize_material(row)
    material["movements"] = movements
    return material


@app.get("/api/materials/export/csv")
def export_materials_csv(
    q: str = Query(default=""),
    category: str = Query(default=""),
    category_id: int | None = Query(default=None),
    stock_state: str = Query(default=""),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_material_filters(q, category, category_id, stock_state)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    r.id, r.name, r.sku, r.category, r.category_id, r.unit, r.quantity, r.min_stock,
                    r.unit_cost, r.supplier, r.location, r.notes, r.custom_fields, r.updated_at
                FROM raw_materials r
                WHERE {" AND ".join(where_clauses)}
                ORDER BY r.name ASC
                """,
                params,
            )
            rows = [_serialize_material(r) for r in cur.fetchall()]

    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(
        [
            "ID",
            "Ham Madde Adı",
            "Stok Kodu (SKU)",
            "Kategori",
            "Miktar",
            "Birim",
            "Kritik Eşik",
            "Birim Maliyet (TL)",
            "Toplam Değer (TL)",
            "Durum",
            "Tedarikçi",
            "Depo / Raf",
            "Not",
            "Son Güncelleme",
        ]
    )
    status_tr = {"ok": "Yeterli", "low": "Kritik", "out": "Tükendi"}
    for r in rows:
        writer.writerow(
            [
                r["id"],
                r["name"],
                r["sku"],
                r["category"],
                r["quantity"],
                r["unit"],
                r["min_stock"],
                r["unit_cost"],
                r["total_value"],
                status_tr.get(r["stock_status"], r["stock_status"]),
                r["supplier"],
                r["location"],
                r["notes"],
                r["updated_at"].strftime("%Y-%m-%d %H:%M") if r["updated_at"] else "",
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="harbor-ham-madde-stok.csv"'},
    )


@app.get("/api/material-categories")
def list_material_categories(_user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            return _fetch_category_tree(cur)


@app.post("/api/material-categories", status_code=status.HTTP_201_CREATED)
def create_material_category(
    body: MaterialCategoryCreate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                if body.parent_id is not None:
                    cur.execute("SELECT id FROM material_categories WHERE id = %s", (body.parent_id,))
                    if not cur.fetchone():
                        raise HTTPException(status_code=400, detail="Üst kategori bulunamadı.")

                cur.execute(
                    """
                    INSERT INTO material_categories (parent_id, name, kind, color, sort_order)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (body.parent_id, body.name.strip(), body.kind, body.color, body.sort_order),
                )
                new_id = cur.fetchone()["id"]
                conn.commit()
                tree = _fetch_category_tree(cur)
                created = next((c for c in tree if c["id"] == new_id), None)
        return created
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(status_code=409, detail="Bu üst kategorinin altında aynı isimde bir kategori zaten mevcut.") from exc


@app.patch("/api/material-categories/{cat_id}")
def update_material_category(
    cat_id: int,
    body: MaterialCategoryUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, parent_id, name, kind, color, sort_order FROM material_categories WHERE id = %s",
                (cat_id,),
            )
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Kategori bulunamadı.")

            new_name = body.name.strip() if body.name is not None else existing["name"]
            new_parent_id = body.parent_id if "parent_id" in body.model_fields_set else existing["parent_id"]
            new_kind = body.kind if body.kind is not None else existing["kind"]
            new_color = body.color if body.color is not None else existing["color"]
            new_sort = body.sort_order if body.sort_order is not None else existing["sort_order"]

            if new_parent_id is not None:
                if new_parent_id == cat_id:
                    raise HTTPException(status_code=400, detail="Bir kategori kendi üst kategorisi olamaz.")
                cur.execute("SELECT id FROM material_categories WHERE id = %s", (new_parent_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=400, detail="Seçilen üst kategori bulunamadı.")
                # Döngü kontrolü: yeni üst kategori bu kategorinin alt öğesi olamaz
                cur.execute(
                    """
                    WITH RECURSIVE desc_cats AS (
                        SELECT id FROM material_categories WHERE id = %s
                        UNION ALL
                        SELECT mc.id FROM material_categories mc
                        JOIN desc_cats dc ON mc.parent_id = dc.id
                    )
                    SELECT 1 FROM desc_cats WHERE id = %s
                    """,
                    (cat_id, new_parent_id),
                )
                if cur.fetchone():
                    raise HTTPException(
                        status_code=400, detail="Bir kategori kendi alt kategorisinin altına taşınamaz."
                    )

            try:
                cur.execute(
                    """
                    UPDATE material_categories
                    SET parent_id = %s, name = %s, kind = %s, color = %s, sort_order = %s
                    WHERE id = %s
                    """,
                    (new_parent_id, new_name, new_kind, new_color, new_sort, cat_id),
                )
            except psycopg.errors.UniqueViolation as exc:
                raise HTTPException(
                    status_code=409, detail="Bu üst kategorinin altında aynı isimde başka bir kategori zaten mevcut."
                ) from exc

            if new_name != existing["name"] or new_parent_id != existing["parent_id"]:
                _sync_material_category_paths(cur)

            conn.commit()
            tree = _fetch_category_tree(cur)
            updated = next((c for c in tree if c["id"] == cat_id), None)
    return updated


@app.delete("/api/material-categories/{cat_id}")
def delete_material_category(cat_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM material_categories WHERE id = %s RETURNING id", (cat_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Kategori bulunamadı.")
    return {"message": "Kategori silindi."}


@app.get("/api/materials")
def list_materials(
    q: str = Query(default=""),
    category: str = Query(default=""),
    category_id: int | None = Query(default=None),
    stock_state: str = Query(default=""),
    sort: str = Query(default="updated_desc"),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_material_filters(q, category, category_id, stock_state)
    where_sql = " AND ".join(where_clauses)

    sort_map = {
        "updated_desc": "r.updated_at DESC, r.id DESC",
        "name_asc": "r.name ASC, r.id ASC",
        "qty_asc": "r.quantity ASC, r.name ASC",
        "qty_desc": "r.quantity DESC, r.name ASC",
        "value_desc": "(r.quantity * r.unit_cost) DESC, r.name ASC",
    }
    order_sql = sort_map.get(sort, sort_map["updated_desc"])

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                {CATEGORY_TREE_CTE}
                SELECT
                    r.id, r.name, r.sku, r.category, r.category_id, r.unit, r.quantity, r.min_stock,
                    r.unit_cost, r.supplier, r.location, r.notes, r.custom_fields,
                    r.created_at, r.updated_at,
                    COALESCE(ct.name, r.category) AS category_name,
                    COALESCE(ct.parent_name, '') AS category_parent_name,
                    COALESCE(ct.root_name, '') AS category_root_name,
                    COALESCE(ct.full_path, r.category) AS category_path,
                    COALESCE(ct.depth, 0) AS category_depth,
                    COALESCE(ct.kind, 'general') AS category_kind,
                    COALESCE(ct.color, '#0f766e') AS category_color
                FROM raw_materials r
                LEFT JOIN cat_tree ct ON ct.id = r.category_id
                WHERE {where_sql}
                ORDER BY {order_sql}
                """,
                params,
            )
            items = [_serialize_material(r) for r in cur.fetchall()]

            category_objects = _fetch_category_tree(cur)
            cat_names = [c["full_path"] for c in category_objects]

            cur.execute(
                """
                SELECT
                    COUNT(*) AS total_materials,
                    COUNT(*) FILTER (WHERE quantity <= 0) AS out_of_stock_count,
                    COUNT(*) FILTER (WHERE quantity > 0 AND min_stock > 0 AND quantity <= min_stock) AS low_stock_count,
                    COALESCE(SUM(quantity * unit_cost), 0) AS total_value
                FROM raw_materials
                """
            )
            s = cur.fetchone()

    return {
        "items": items,
        "total": len(items),
        "categories": cat_names,
        "category_objects": category_objects,
        "summary": {
            "total_materials": s["total_materials"],
            "out_of_stock_count": s["out_of_stock_count"],
            "low_stock_count": s["low_stock_count"],
            "critical_total": s["out_of_stock_count"] + s["low_stock_count"],
            "total_value": round(float(s["total_value"] or 0), 2),
        },
    }


@app.post("/api/materials", status_code=status.HTTP_201_CREATED)
def create_material(
    body: RawMaterialCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    custom_fields = _clean_custom_fields(body.custom_fields)
    with get_conn() as conn:
        with conn.cursor() as cur:
            resolved_cat_id, resolved_cat_path = _resolve_material_category(cur, body.category_id, body.category)
            cur.execute(
                """
                INSERT INTO raw_materials (
                    name, sku, category, category_id, unit, quantity, min_stock, unit_cost,
                    supplier, location, notes, custom_fields, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    body.name,
                    body.sku,
                    resolved_cat_path,
                    resolved_cat_id,
                    body.unit,
                    body.quantity,
                    body.min_stock,
                    body.unit_cost,
                    body.supplier,
                    body.location,
                    body.notes,
                    Jsonb(custom_fields),
                    user["id"],
                ),
            )
            material_id = cur.fetchone()["id"]

            if body.quantity > 0:
                cur.execute(
                    """
                    INSERT INTO stock_movements (
                        material_id, movement_type, quantity, previous_qty, new_qty, note, created_by
                    )
                    VALUES (%s, 'in', %s, 0, %s, %s, %s)
                    """,
                    (material_id, body.quantity, body.quantity, "Açılış stoğu", user["id"]),
                )
        conn.commit()
        return _fetch_material_full(conn, material_id)


@app.get("/api/materials/{material_id}")
def get_material(material_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        material = _fetch_material_full(conn, material_id)
    if not material:
        raise HTTPException(status_code=404, detail="Ham madde kaydı bulunamadı.")
    return material


@app.put("/api/materials/{material_id}")
def update_material(
    material_id: int,
    body: RawMaterialUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    updates: list[str] = []
    params: list[Any] = []

    for field in ("name", "sku", "unit", "supplier", "location", "notes"):
        val = getattr(body, field)
        if val is not None:
            updates.append(f"{field} = %s")
            params.append(val.strip())

    if body.min_stock is not None:
        updates.append("min_stock = %s")
        params.append(body.min_stock)
    if body.unit_cost is not None:
        updates.append("unit_cost = %s")
        params.append(body.unit_cost)
    if body.custom_fields is not None:
        updates.append("custom_fields = %s")
        params.append(Jsonb(_clean_custom_fields(body.custom_fields)))

    cat_touched = "category_id" in body.model_fields_set or "category" in body.model_fields_set

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM raw_materials WHERE id = %s", (material_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Ham madde kaydı bulunamadı.")

            if cat_touched:
                resolved_cat_id, resolved_cat_path = _resolve_material_category(cur, body.category_id, body.category)
                updates.append("category_id = %s")
                params.append(resolved_cat_id)
                updates.append("category = %s")
                params.append(resolved_cat_path)

            if updates:
                params.append(material_id)
                cur.execute(
                    f"UPDATE raw_materials SET {', '.join(updates)} WHERE id = %s",
                    params,
                )
        conn.commit()
        return _fetch_material_full(conn, material_id)


@app.delete("/api/materials/{material_id}")
def delete_material(material_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM raw_materials WHERE id = %s RETURNING id", (material_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Ham madde kaydı bulunamadı.")
    return {"message": "Ham madde kaydı silindi."}


@app.post("/api/materials/{material_id}/movements", status_code=status.HTTP_201_CREATED)
def record_stock_movement(
    material_id: int,
    body: StockMovementCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    if body.movement_type in ("in", "out") and body.quantity <= 0:
        raise HTTPException(status_code=400, detail="Giriş veya çıkış miktarı 0'dan büyük olmalıdır.")

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, quantity FROM raw_materials WHERE id = %s FOR UPDATE",
                (material_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Ham madde kaydı bulunamadı.")

            prev_qty = float(row["quantity"])
            if body.movement_type == "in":
                new_qty = round(prev_qty + body.quantity, 3)
            elif body.movement_type == "out":
                if body.quantity > prev_qty:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Yetersiz stok! Mevcut miktar: {prev_qty:g}",
                    )
                new_qty = round(prev_qty - body.quantity, 3)
            else:
                new_qty = round(body.quantity, 3)

            cur.execute(
                "UPDATE raw_materials SET quantity = %s WHERE id = %s",
                (new_qty, material_id),
            )
            cur.execute(
                """
                INSERT INTO stock_movements (
                    material_id, movement_type, quantity, previous_qty, new_qty, note, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    material_id,
                    body.movement_type,
                    body.quantity,
                    prev_qty,
                    new_qty,
                    body.note.strip(),
                    user["id"],
                ),
            )
        conn.commit()
        return _fetch_material_full(conn, material_id)


# ---------------------------------------------------------------------------
# Sabun Üretim & Reçete Hesaplama (SAP + Otomatik Stok Düşme)
# ---------------------------------------------------------------------------
KOH_FACTOR = 1.4025


def _grams_to_material_unit(grams: float, unit: str) -> float:
    u = (unit or "").strip().lower()
    if u in ("kg", "litre", "lt", "l"):
        return round(grams / 1000.0, 3)
    if u == "ton":
        return round(grams / 1_000_000.0, 3)
    return round(grams, 3)


def _serialize_soap_batch(row: dict[str, Any]) -> dict[str, Any]:
    float_cols = (
        "superfat_pct",
        "water_pct",
        "cure_loss_pct",
        "bar_weight_g",
        "total_oil_g",
        "lye_g",
        "water_g",
        "additives_g",
        "wet_weight_g",
        "cured_weight_g",
        "total_cost",
        "cost_per_bar",
    )
    out = dict(row)
    for col in float_cols:
        if col in out and out[col] is not None:
            out[col] = round(float(out[col]), 2)
    return out


@app.get("/api/soap/batches")
def list_soap_batches(
    category: str = Query(default=""),
    _user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if category.strip():
                cur.execute(
                    """
                    SELECT
                        b.*, COALESCE(u.full_name, 'Sistem') AS author_name
                    FROM soap_batches b
                    LEFT JOIN users u ON u.id = b.created_by
                    WHERE LOWER(b.category) = LOWER(%s)
                    ORDER BY b.created_at DESC
                    LIMIT 100
                    """,
                    (category.strip(),),
                )
            else:
                cur.execute(
                    """
                    SELECT
                        b.*, COALESCE(u.full_name, 'Sistem') AS author_name
                    FROM soap_batches b
                    LEFT JOIN users u ON u.id = b.created_by
                    ORDER BY b.created_at DESC
                    LIMIT 100
                    """
                )
            items = [_serialize_soap_batch(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT DISTINCT category
                FROM soap_batches
                WHERE category <> ''
                ORDER BY category ASC
                """
            )
            used_cats = [r["category"] for r in cur.fetchall()]
    return {"items": items, "total": len(items), "categories": used_cats}


@app.post("/api/soap/batches", status_code=status.HTTP_201_CREATED)
def create_soap_batch(
    body: SoapBatchCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    oils = [i for i in body.ingredients if i.role == "oil"]
    additives = [i for i in body.ingredients if i.role == "additive"]
    if not oils:
        raise HTTPException(status_code=400, detail="En az bir adet yağ eklemelisiniz.")

    total_oil_g = round(sum(i.grams for i in oils), 2)
    additives_g = round(sum(i.grams for i in additives), 2)
    factor = KOH_FACTOR if body.lye_type == "KOH" else 1.0
    raw_lye_g = sum(i.grams * i.sap_naoh * factor for i in oils)
    lye_g = round(raw_lye_g * (1.0 - body.superfat_pct / 100.0), 2)
    water_g = round(total_oil_g * (body.water_pct / 100.0), 2)
    wet_weight_g = round(total_oil_g + lye_g + water_g + additives_g, 2)
    cured_weight_g = round(wet_weight_g * (1.0 - body.cure_loss_pct / 100.0), 2)
    bar_count = int(cured_weight_g // body.bar_weight_g) if body.bar_weight_g > 0 else 0

    total_cost = round(
        sum((i.grams / 1000.0) * i.unit_cost_per_kg for i in body.ingredients)
        + (lye_g / 1000.0) * body.lye_cost_per_kg,
        2,
    )
    cost_per_bar = round(total_cost / bar_count, 2) if bar_count > 0 else 0.0

    # Stoktan düşülecek gramları material_id bazında topla
    deduct_map: dict[int, float] = {}
    if body.deduct_from_stock:
        for ing in body.ingredients:
            if ing.material_id:
                deduct_map[ing.material_id] = deduct_map.get(ing.material_id, 0.0) + ing.grams
        if body.lye_material_id and lye_g > 0:
            deduct_map[body.lye_material_id] = deduct_map.get(body.lye_material_id, 0.0) + lye_g

    serialized_ingredients = [i.model_dump() for i in body.ingredients]

    with get_conn() as conn:
        with conn.cursor() as cur:
            if body.deduct_from_stock and deduct_map:
                for mid in sorted(deduct_map.keys()):
                    grams_needed = deduct_map[mid]
                    cur.execute(
                        "SELECT id, name, unit, quantity FROM raw_materials WHERE id = %s FOR UPDATE",
                        (mid,),
                    )
                    mat = cur.fetchone()
                    if not mat:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Stoktan düşülecek ham madde bulunamadı (ID: {mid}).",
                        )
                    need_in_unit = _grams_to_material_unit(grams_needed, mat["unit"])
                    prev_qty = float(mat["quantity"])
                    if need_in_unit > prev_qty:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"'{mat['name']}' için yetersiz stok! "
                                f"Gerekli: {need_in_unit:g} {mat['unit']}, Mevcut: {prev_qty:g} {mat['unit']}"
                            ),
                        )
                    new_qty = round(prev_qty - need_in_unit, 3)
                    cur.execute(
                        "UPDATE raw_materials SET quantity = %s WHERE id = %s",
                        (new_qty, mid),
                    )
                    cur.execute(
                        """
                        INSERT INTO stock_movements (
                            material_id, movement_type, quantity, previous_qty, new_qty, note, created_by
                        )
                        VALUES (%s, 'out', %s, %s, %s, %s, %s)
                        """,
                        (
                            mid,
                            need_in_unit,
                            prev_qty,
                            new_qty,
                            f"Sabun Üretimi: {body.name.strip()}",
                            user["id"],
                        ),
                    )

            cur.execute(
                """
                INSERT INTO soap_batches (
                    name, category, lye_type, superfat_pct, water_pct, cure_loss_pct, bar_weight_g,
                    total_oil_g, lye_g, water_g, additives_g, wet_weight_g, cured_weight_g,
                    bar_count, total_cost, cost_per_bar, ingredients, deducted_from_stock,
                    notes, created_by
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s
                )
                RETURNING *
                """,
                (
                    body.name.strip(),
                    body.category.strip(),
                    body.lye_type,
                    body.superfat_pct,
                    body.water_pct,
                    body.cure_loss_pct,
                    body.bar_weight_g,
                    total_oil_g,
                    lye_g,
                    water_g,
                    additives_g,
                    wet_weight_g,
                    cured_weight_g,
                    bar_count,
                    total_cost,
                    cost_per_bar,
                    Jsonb(serialized_ingredients),
                    bool(body.deduct_from_stock and deduct_map),
                    body.notes.strip(),
                    user["id"],
                ),
            )
            created = cur.fetchone()
            created["author_name"] = user["full_name"]
        conn.commit()
    return _serialize_soap_batch(created)


@app.delete("/api/soap/batches/{batch_id}")
def delete_soap_batch(batch_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM soap_batches WHERE id = %s RETURNING id", (batch_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Üretim kaydı bulunamadı.")
    return {"message": "Üretim kaydı silindi."}


# ---------------------------------------------------------------------------
# Satış Ürünleri Modülü (4 Seviyeli Kategori + Reçete/BOM + Ham Madde Stok Senkronizasyonu)
# ---------------------------------------------------------------------------
def _fetch_product_category_tree(cur: Any) -> list[dict[str, Any]]:
    cur.execute(
        f"""
        {PRODUCT_CATEGORY_TREE_CTE}
        SELECT
            pt.id, pt.parent_id, pt.name, pt.color, pt.sort_order, pt.created_at,
            pt.depth, pt.full_path, pt.parent_name, pt.root_id, pt.root_name,
            (
                SELECT COUNT(*)
                FROM sales_products p
                WHERE p.category_id = pt.id
            ) AS direct_product_count,
            (
                SELECT COUNT(*)
                FROM sales_products p
                JOIN pcat_tree child ON child.id = p.category_id
                WHERE pt.id = ANY(child.id_path)
            ) AS product_count
        FROM pcat_tree pt
        ORDER BY pt.order_path ASC
        """
    )
    return cur.fetchall()


def _sync_product_category_paths(cur: Any) -> None:
    cur.execute(
        f"""
        {PRODUCT_CATEGORY_TREE_CTE}
        UPDATE sales_products p
        SET category = pt.full_path
        FROM pcat_tree pt
        WHERE p.category_id = pt.id
          AND p.category IS DISTINCT FROM pt.full_path
        """
    )


def _resolve_product_category(
    cur: Any, category_id: int | None, category_text: str | None
) -> tuple[int | None, str]:
    if category_id is not None:
        cur.execute(
            f"{PRODUCT_CATEGORY_TREE_CTE} SELECT id, full_path FROM pcat_tree WHERE id = %s",
            (category_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Seçilen ürün kategorisi bulunamadı.")
        return row["id"], row["full_path"]

    text = (category_text or "").strip()
    if not text:
        return None, ""

    cur.execute(
        f"{PRODUCT_CATEGORY_TREE_CTE} SELECT id, full_path FROM pcat_tree WHERE LOWER(full_path) = LOWER(%s) LIMIT 1",
        (text,),
    )
    exact = cur.fetchone()
    if exact:
        return exact["id"], exact["full_path"]

    cur.execute(
        f"{PRODUCT_CATEGORY_TREE_CTE} SELECT id, full_path FROM pcat_tree WHERE LOWER(name) = LOWER(%s)",
        (text,),
    )
    by_name = cur.fetchall()
    if len(by_name) == 1:
        return by_name[0]["id"], by_name[0]["full_path"]

    return None, text


def _convert_ingredient_qty(qty: float, ing_unit: str, mat_unit: str, mat_name: str = "") -> float:
    """Reçetedeki miktarı bağlı ham maddenin stok birimine çevirir."""
    u_in = (ing_unit or "").strip().lower()
    u_mat = (mat_unit or "").strip().lower()
    if u_in == u_mat:
        return qty

    to_grams = {
        "gr": 1.0,
        "g": 1.0,
        "kg": 1000.0,
        "ton": 1_000_000.0,
        "ml": 1.0,
        "litre": 1000.0,
        "lt": 1000.0,
        "l": 1000.0,
    }
    if u_in in to_grams and u_mat in to_grams:
        return (qty * to_grams[u_in]) / to_grams[u_mat]

    raise HTTPException(
        status_code=400,
        detail=f"'{mat_name or 'Ham madde'}' stoğu '{mat_unit}' biriminde; reçetede '{ing_unit}' yerine uyumlu birim seçin.",
    )


def _enrich_product(row: dict[str, Any], raw_ings: list[dict[str, Any]]) -> dict[str, Any]:
    stock_qty = float(row.get("stock_qty") or 0)
    min_stock = float(row.get("min_stock") or 0)
    extra_cost = float(row.get("extra_cost") or 0)
    sale_price = float(row.get("sale_price") or 0)

    ingredients: list[dict[str, Any]] = []
    materials_cost = 0.0
    per_mat_need: dict[int, tuple[float, float]] = {}

    for ing in raw_ings:
        iqty = float(ing.get("quantity") or 0)
        iunit = ing.get("unit") or "gr"
        mat_id = ing.get("material_id")
        mat_unit = ing.get("material_unit") or iunit
        mat_cost = float(ing.get("material_unit_cost") or 0)
        mat_stock = float(ing.get("material_stock_qty") or 0)
        mat_name = ing.get("live_material_name") or ing.get("material_name") or ""

        qty_in_mat_unit = 0.0
        compatible = True
        try:
            qty_in_mat_unit = _convert_ingredient_qty(iqty, iunit, mat_unit, mat_name)
        except HTTPException:
            compatible = False

        ing_cost = round(qty_in_mat_unit * mat_cost, 4) if (mat_id and compatible) else 0.0
        materials_cost += ing_cost

        if mat_id and compatible and qty_in_mat_unit > 0:
            prev_need, _ = per_mat_need.get(mat_id, (0.0, mat_stock))
            per_mat_need[mat_id] = (prev_need + qty_in_mat_unit, mat_stock)

        ingredients.append(
            {
                "id": ing["id"],
                "material_id": mat_id,
                "material_name": mat_name,
                "material_sku": ing.get("material_sku") or "",
                "material_category": ing.get("material_category") or "",
                "material_unit": mat_unit,
                "material_stock_qty": round(mat_stock, 3),
                "material_unit_cost": round(mat_cost, 2),
                "quantity": round(iqty, 4),
                "unit": iunit,
                "qty_in_material_unit": round(qty_in_mat_unit, 6),
                "ingredient_cost": round(ing_cost, 2),
                "compatible": compatible,
            }
        )

    materials_cost_r = round(materials_cost, 2)
    unit_cost = round(materials_cost_r + extra_cost, 2)
    profit_per_unit = round(sale_price - unit_cost, 2)
    profit_margin_pct = round(((sale_price - unit_cost) / sale_price) * 100.0, 1) if sale_price > 0 else 0.0

    max_producible: int | None = None
    if per_mat_need:
        caps = [int((stock + 1e-9) // need) for need, stock in per_mat_need.values() if need > 0]
        max_producible = max(0, min(caps)) if caps else 0

    if stock_qty <= 0:
        stock_status = "out"
    elif min_stock > 0 and stock_qty <= min_stock:
        stock_status = "low"
    else:
        stock_status = "ok"

    return {
        **row,
        "stock_qty": round(stock_qty, 3),
        "min_stock": round(min_stock, 3),
        "extra_cost": round(extra_cost, 2),
        "materials_cost": materials_cost_r,
        "unit_cost": unit_cost,
        "sale_price": round(sale_price, 2),
        "profit_per_unit": profit_per_unit,
        "profit_margin_pct": profit_margin_pct,
        "stock_cost_value": round(stock_qty * unit_cost, 2),
        "stock_sale_value": round(stock_qty * sale_price, 2),
        "stock_status": stock_status,
        "max_producible_qty": max_producible,
        "ingredients": ingredients,
    }


def _fetch_ingredients_for_products(cur: Any, product_ids: list[int]) -> dict[int, list[dict[str, Any]]]:
    if not product_ids:
        return {}
    cur.execute(
        """
        SELECT
            pi.id, pi.product_id, pi.material_id, pi.material_name, pi.quantity, pi.unit, pi.sort_order,
            r.name AS live_material_name, r.sku AS material_sku, r.category AS material_category,
            r.unit AS material_unit, r.quantity AS material_stock_qty, r.unit_cost AS material_unit_cost
        FROM product_ingredients pi
        LEFT JOIN raw_materials r ON r.id = pi.material_id
        WHERE pi.product_id = ANY(%s)
        ORDER BY pi.sort_order ASC, pi.id ASC
        """,
        (product_ids,),
    )
    by_pid: dict[int, list[dict[str, Any]]] = {pid: [] for pid in product_ids}
    for r in cur.fetchall():
        by_pid.setdefault(r["product_id"], []).append(r)
    return by_pid


def _replace_product_ingredients(
    cur: Any, product_id: int, ingredients: list[Any]
) -> None:
    cur.execute("DELETE FROM product_ingredients WHERE product_id = %s", (product_id,))
    if not ingredients:
        return

    mat_ids = list({ing.material_id for ing in ingredients})
    cur.execute(
        "SELECT id, name, unit FROM raw_materials WHERE id = ANY(%s)",
        (mat_ids,),
    )
    mat_map = {r["id"]: r for r in cur.fetchall()}

    for idx, ing in enumerate(ingredients):
        mat = mat_map.get(ing.material_id)
        if not mat:
            raise HTTPException(
                status_code=400,
                detail=f"Reçetedeki ham madde (ID #{ing.material_id}) bulunamadı.",
            )
        # Birim uyumluluğunu hemen doğrula
        _convert_ingredient_qty(ing.quantity, ing.unit, mat["unit"], mat["name"])
        cur.execute(
            """
            INSERT INTO product_ingredients (product_id, material_id, material_name, quantity, unit, sort_order)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (product_id, mat["id"], mat["name"], ing.quantity, ing.unit.strip(), (idx + 1) * 10),
        )


def _apply_bom_raw_materials_delta(
    cur: Any,
    product_id: int,
    multiplier: float,
    direction: str,
    movement_note: str,
    user_id: int | None,
) -> bool:
    """Reçetedeki tüm ham maddeleri atomik olarak stoktan düşer ('out') veya stoğa ekler ('in')."""
    if multiplier <= 0:
        return False

    cur.execute(
        """
        SELECT pi.material_id, pi.material_name, pi.quantity, pi.unit,
               r.name AS live_name, r.unit AS mat_unit
        FROM product_ingredients pi
        LEFT JOIN raw_materials r ON r.id = pi.material_id
        WHERE pi.product_id = %s
        """,
        (product_id,),
    )
    rows = cur.fetchall()
    if not rows:
        return False

    deltas: dict[int, float] = {}
    for row in rows:
        mid = row["material_id"]
        if not mid or not row["mat_unit"]:
            raise HTTPException(
                status_code=400,
                detail=f"Reçetedeki '{row['material_name']}' ham maddesi artık stokta bulunmuyor; önce reçeteyi güncelleyin.",
            )
        delta_mat = _convert_ingredient_qty(
            float(row["quantity"]) * multiplier,
            row["unit"],
            row["mat_unit"],
            row["live_name"] or row["material_name"],
        )
        deltas[mid] = deltas.get(mid, 0.0) + delta_mat

    if not deltas:
        return False

    # Deadlock önlemek için material_id sırasına göre kilitle
    locked: list[tuple[int, dict[str, Any], float]] = []
    for mid in sorted(deltas.keys()):
        req_amt = round(deltas[mid], 3)
        if req_amt <= 0:
            continue
        cur.execute(
            "SELECT id, name, unit, quantity FROM raw_materials WHERE id = %s FOR UPDATE",
            (mid,),
        )
        m = cur.fetchone()
        if not m:
            raise HTTPException(status_code=404, detail=f"Bağlı ham madde (#{mid}) bulunamadı.")
        cur_qty = float(m["quantity"])
        if direction == "out" and cur_qty + 1e-6 < req_amt:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Yetersiz ham madde stoğu: '{m['name']}' için {req_amt:.3f} {m['unit']} gerekli, "
                    f"mevcut stok {cur_qty:.3f} {m['unit']}."
                ),
            )
        locked.append((mid, m, req_amt))

    for mid, m, req_amt in locked:
        prev_qty = float(m["quantity"])
        if direction == "out":
            new_qty = max(0.0, round(prev_qty - req_amt, 3))
            mv_type = "out"
        else:
            new_qty = round(prev_qty + req_amt, 3)
            mv_type = "in"

        cur.execute("UPDATE raw_materials SET quantity = %s WHERE id = %s", (new_qty, mid))
        cur.execute(
            """
            INSERT INTO stock_movements (
                material_id, movement_type, quantity, previous_qty, new_qty, note, created_by
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (mid, mv_type, req_amt, prev_qty, new_qty, movement_note, user_id),
        )
    return True


def _fetch_product_full(conn: psycopg.Connection, product_id: int) -> dict[str, Any] | None:
    with conn.cursor() as cur:
        cur.execute(
            f"""
            {PRODUCT_CATEGORY_TREE_CTE}
            SELECT
                p.id, p.name, p.sku, p.category, p.category_id, p.unit, p.stock_qty, p.min_stock,
                p.extra_cost, p.sale_price, p.notes, p.custom_fields,
                p.created_by, p.created_at, p.updated_at,
                COALESCE(pt.name, p.category) AS category_name,
                COALESCE(pt.parent_name, '') AS category_parent_name,
                COALESCE(pt.root_name, '') AS category_root_name,
                COALESCE(pt.full_path, p.category) AS category_path,
                COALESCE(pt.depth, 0) AS category_depth,
                COALESCE(pt.color, '#0f766e') AS category_color
            FROM sales_products p
            LEFT JOIN pcat_tree pt ON pt.id = p.category_id
            WHERE p.id = %s
            """,
            (product_id,),
        )
        row = cur.fetchone()
        if not row:
            return None

        ings = _fetch_ingredients_for_products(cur, [product_id]).get(product_id, [])

        cur.execute(
            """
            SELECT
                pm.id, pm.product_id, pm.action_type, pm.quantity, pm.previous_qty, pm.new_qty,
                pm.affected_raw_materials, pm.unit_cost_snapshot, pm.sale_price_snapshot,
                pm.note, pm.created_at, COALESCE(u.full_name, 'Sistem') AS author_name
            FROM product_movements pm
            LEFT JOIN users u ON u.id = pm.created_by
            WHERE pm.product_id = %s
            ORDER BY pm.created_at DESC
            LIMIT 50
            """,
            (product_id,),
        )
        movements = [
            {
                **m,
                "quantity": round(float(m["quantity"] or 0), 3),
                "previous_qty": round(float(m["previous_qty"] or 0), 3),
                "new_qty": round(float(m["new_qty"] or 0), 3),
                "unit_cost_snapshot": round(float(m["unit_cost_snapshot"] or 0), 2),
                "sale_price_snapshot": round(float(m["sale_price_snapshot"] or 0), 2),
            }
            for m in cur.fetchall()
        ]

    product = _enrich_product(row, ings)
    product["movements"] = movements
    return product


def _build_product_filters(
    q: str, category_id: int | None, stock_state: str
) -> tuple[list[str], list[Any]]:
    where_clauses: list[str] = ["TRUE"]
    params: list[Any] = []

    if q.strip():
        pattern = f"%{q.strip()}%"
        where_clauses.append(
            """
            (
                p.name ILIKE %s OR
                p.sku ILIKE %s OR
                p.category ILIKE %s OR
                p.notes ILIKE %s OR
                p.custom_fields::text ILIKE %s
            )
            """
        )
        params.extend([pattern] * 5)

    if category_id is not None:
        where_clauses.append(
            """
            p.category_id IN (
                WITH RECURSIVE desc_pcats AS (
                    SELECT id FROM product_categories WHERE id = %s
                    UNION ALL
                    SELECT pc.id FROM product_categories pc
                    JOIN desc_pcats dp ON pc.parent_id = dp.id
                )
                SELECT id FROM desc_pcats
            )
            """
        )
        params.append(category_id)

    st = stock_state.strip()
    if st == "out":
        where_clauses.append("p.stock_qty <= 0")
    elif st == "low":
        where_clauses.append("(p.stock_qty <= 0 OR (p.min_stock > 0 AND p.stock_qty <= p.min_stock))")
    elif st == "ok":
        where_clauses.append("(p.stock_qty > 0 AND (p.min_stock <= 0 OR p.stock_qty > p.min_stock))")

    return where_clauses, params


@app.get("/api/product-categories")
def list_product_categories(_user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            return _fetch_product_category_tree(cur)


@app.post("/api/product-categories", status_code=status.HTTP_201_CREATED)
def create_product_category(
    body: ProductCategoryCreate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                if body.parent_id is not None:
                    cur.execute("SELECT id FROM product_categories WHERE id = %s", (body.parent_id,))
                    if not cur.fetchone():
                        raise HTTPException(status_code=400, detail="Üst ürün kategorisi bulunamadı.")

                cur.execute(
                    """
                    INSERT INTO product_categories (parent_id, name, color, sort_order)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id
                    """,
                    (body.parent_id, body.name.strip(), body.color, body.sort_order),
                )
                new_id = cur.fetchone()["id"]
                conn.commit()
                tree = _fetch_product_category_tree(cur)
                created = next((c for c in tree if c["id"] == new_id), None)
        return created
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(
            status_code=409, detail="Bu üst kategorinin altında aynı isimde bir ürün kategorisi zaten mevcut."
        ) from exc


@app.patch("/api/product-categories/{cat_id}")
def update_product_category(
    cat_id: int,
    body: ProductCategoryUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, parent_id, name, color, sort_order FROM product_categories WHERE id = %s",
                (cat_id,),
            )
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Ürün kategorisi bulunamadı.")

            new_name = body.name.strip() if body.name is not None else existing["name"]
            new_parent_id = body.parent_id if "parent_id" in body.model_fields_set else existing["parent_id"]
            new_color = body.color if body.color is not None else existing["color"]
            new_sort = body.sort_order if body.sort_order is not None else existing["sort_order"]

            if new_parent_id is not None:
                if new_parent_id == cat_id:
                    raise HTTPException(status_code=400, detail="Bir kategori kendi üst kategorisi olamaz.")
                cur.execute("SELECT id FROM product_categories WHERE id = %s", (new_parent_id,))
                if not cur.fetchone():
                    raise HTTPException(status_code=400, detail="Seçilen üst kategori bulunamadı.")
                cur.execute(
                    """
                    WITH RECURSIVE desc_pcats AS (
                        SELECT id FROM product_categories WHERE id = %s
                        UNION ALL
                        SELECT pc.id FROM product_categories pc
                        JOIN desc_pcats dp ON pc.parent_id = dp.id
                    )
                    SELECT 1 FROM desc_pcats WHERE id = %s
                    """,
                    (cat_id, new_parent_id),
                )
                if cur.fetchone():
                    raise HTTPException(
                        status_code=400, detail="Bir kategori kendi alt kategorisinin altına taşınamaz."
                    )

            try:
                cur.execute(
                    """
                    UPDATE product_categories
                    SET parent_id = %s, name = %s, color = %s, sort_order = %s
                    WHERE id = %s
                    """,
                    (new_parent_id, new_name, new_color, new_sort, cat_id),
                )
            except psycopg.errors.UniqueViolation as exc:
                raise HTTPException(
                    status_code=409, detail="Bu üst kategorinin altında aynı isimde başka bir kategori zaten mevcut."
                ) from exc

            if new_name != existing["name"] or new_parent_id != existing["parent_id"]:
                _sync_product_category_paths(cur)

            conn.commit()
            tree = _fetch_product_category_tree(cur)
            updated = next((c for c in tree if c["id"] == cat_id), None)
    return updated


@app.delete("/api/product-categories/{cat_id}")
def delete_product_category(cat_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM product_categories WHERE id = %s RETURNING id", (cat_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Ürün kategorisi bulunamadı.")
    return {"message": "Ürün kategorisi silindi."}


@app.get("/api/products/export/csv")
def export_products_csv(
    q: str = Query(default=""),
    category_id: int | None = Query(default=None),
    stock_state: str = Query(default=""),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_product_filters(q, category_id, stock_state)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                {PRODUCT_CATEGORY_TREE_CTE}
                SELECT
                    p.id, p.name, p.sku, p.category, p.category_id, p.unit, p.stock_qty, p.min_stock,
                    p.extra_cost, p.sale_price, p.notes, p.custom_fields, p.created_at, p.updated_at,
                    COALESCE(pt.name, p.category) AS category_name,
                    COALESCE(pt.parent_name, '') AS category_parent_name,
                    COALESCE(pt.root_name, '') AS category_root_name,
                    COALESCE(pt.full_path, p.category) AS category_path,
                    COALESCE(pt.depth, 0) AS category_depth,
                    COALESCE(pt.color, '#0f766e') AS category_color
                FROM sales_products p
                LEFT JOIN pcat_tree pt ON pt.id = p.category_id
                WHERE {" AND ".join(where_clauses)}
                ORDER BY p.name ASC
                """,
                params,
            )
            raw_rows = cur.fetchall()
            ings_map = _fetch_ingredients_for_products(cur, [r["id"] for r in raw_rows])
            items = [_enrich_product(r, ings_map.get(r["id"], [])) for r in raw_rows]

    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(
        [
            "ID",
            "Ürün Adı",
            "SKU",
            "Kategori",
            "Hazır Stok",
            "Birim",
            "Malzeme Maliyeti (TL)",
            "Ek Maliyet (TL)",
            "Birim Maliyet (TL)",
            "Satış Fiyatı (TL)",
            "Birim Kar (TL)",
            "Kar Marjı (%)",
            "Kullanılan Malzemeler",
        ]
    )
    for p in items:
        rec_str = "; ".join(f"{i['material_name']} ({i['quantity']} {i['unit']})" for i in p["ingredients"])
        writer.writerow(
            [
                p["id"],
                p["name"],
                p["sku"],
                p["category"],
                p["stock_qty"],
                p["unit"],
                p["materials_cost"],
                p["extra_cost"],
                p["unit_cost"],
                p["sale_price"],
                p["profit_per_unit"],
                p["profit_margin_pct"],
                rec_str,
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="harbor-satis-urunleri.csv"'},
    )


@app.get("/api/products")
def list_products(
    q: str = Query(default=""),
    category_id: int | None = Query(default=None),
    stock_state: str = Query(default=""),
    sort: str = Query(default="updated_desc"),
    _user: dict[str, Any] = Depends(get_current_user),
):
    where_clauses, params = _build_product_filters(q, category_id, stock_state)
    where_sql = " AND ".join(where_clauses)

    sort_map = {
        "updated_desc": "p.updated_at DESC, p.id DESC",
        "name_asc": "p.name ASC, p.id ASC",
        "price_desc": "p.sale_price DESC, p.name ASC",
        "price_asc": "p.sale_price ASC, p.name ASC",
        "stock_asc": "p.stock_qty ASC, p.name ASC",
        "stock_desc": "p.stock_qty DESC, p.name ASC",
    }
    order_sql = sort_map.get(sort, sort_map["updated_desc"])

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                {PRODUCT_CATEGORY_TREE_CTE}
                SELECT
                    p.id, p.name, p.sku, p.category, p.category_id, p.unit, p.stock_qty, p.min_stock,
                    p.extra_cost, p.sale_price, p.notes, p.custom_fields, p.created_at, p.updated_at,
                    COALESCE(pt.name, p.category) AS category_name,
                    COALESCE(pt.parent_name, '') AS category_parent_name,
                    COALESCE(pt.root_name, '') AS category_root_name,
                    COALESCE(pt.full_path, p.category) AS category_path,
                    COALESCE(pt.depth, 0) AS category_depth,
                    COALESCE(pt.color, '#0f766e') AS category_color
                FROM sales_products p
                LEFT JOIN pcat_tree pt ON pt.id = p.category_id
                WHERE {where_sql}
                ORDER BY {order_sql}
                """,
                params,
            )
            raw_rows = cur.fetchall()
            ings_map = _fetch_ingredients_for_products(cur, [r["id"] for r in raw_rows])
            items = [_enrich_product(r, ings_map.get(r["id"], [])) for r in raw_rows]

            category_objects = _fetch_product_category_tree(cur)

            # Genel özet (tüm satış ürünleri üzerinden)
            cur.execute(
                """
                SELECT id, stock_qty, min_stock, extra_cost, sale_price
                FROM sales_products
                """
            )
            all_rows = cur.fetchall()
            all_ings = _fetch_ingredients_for_products(cur, [r["id"] for r in all_rows])
            all_enriched = [_enrich_product(r, all_ings.get(r["id"], [])) for r in all_rows]

            total_products = len(all_enriched)
            total_stock_units = round(sum(p["stock_qty"] for p in all_enriched), 3)
            out_cnt = sum(1 for p in all_enriched if p["stock_status"] == "out")
            low_cnt = sum(1 for p in all_enriched if p["stock_status"] == "low")
            total_cost_value = round(sum(p["stock_cost_value"] for p in all_enriched), 2)
            total_sale_value = round(sum(p["stock_sale_value"] for p in all_enriched), 2)

    return {
        "items": items,
        "total": len(items),
        "category_objects": category_objects,
        "summary": {
            "total_products": total_products,
            "total_stock_units": total_stock_units,
            "out_of_stock_count": out_cnt,
            "low_stock_count": low_cnt,
            "critical_total": out_cnt + low_cnt,
            "total_cost_value": total_cost_value,
            "total_sale_value": total_sale_value,
        },
    }


@app.post("/api/products", status_code=status.HTTP_201_CREATED)
def create_product(
    body: SalesProductCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    custom_fields = _clean_custom_fields(body.custom_fields)
    with get_conn() as conn:
        with conn.cursor() as cur:
            resolved_cat_id, resolved_cat_path = _resolve_product_category(cur, body.category_id, body.category)
            cur.execute(
                """
                INSERT INTO sales_products (
                    name, sku, category, category_id, unit, stock_qty, min_stock,
                    extra_cost, sale_price, notes, custom_fields, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (
                    body.name,
                    body.sku,
                    resolved_cat_path,
                    resolved_cat_id,
                    body.unit,
                    body.stock_qty,
                    body.min_stock,
                    body.extra_cost,
                    body.sale_price,
                    body.notes,
                    Jsonb(custom_fields),
                    user["id"],
                ),
            )
            product_id = cur.fetchone()["id"]
            _replace_product_ingredients(cur, product_id, body.ingredients)

            affected_rm = False
            if body.stock_qty > 0:
                if body.deduct_raw_materials and body.ingredients:
                    affected_rm = _apply_bom_raw_materials_delta(
                        cur,
                        product_id,
                        body.stock_qty,
                        "out",
                        f"Satış ürünü üretimi (açılış): {body.name} (+{body.stock_qty:g} {body.unit})",
                        user["id"],
                    )
                cur.execute(
                    """
                    INSERT INTO product_movements (
                        product_id, action_type, quantity, previous_qty, new_qty,
                        affected_raw_materials, sale_price_snapshot, note, created_by
                    )
                    VALUES (%s, %s, %s, 0, %s, %s, %s, %s, %s)
                    """,
                    (
                        product_id,
                        "produce" if affected_rm else "adjust",
                        body.stock_qty,
                        body.stock_qty,
                        affected_rm,
                        body.sale_price,
                        "Açılış üretimi (ham maddeden düşüldü)" if affected_rm else "Açılış ürün stoğu",
                        user["id"],
                    ),
                )
        conn.commit()
        return _fetch_product_full(conn, product_id)


@app.get("/api/products/{product_id}")
def get_product(product_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        product = _fetch_product_full(conn, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Satış ürünü bulunamadı.")
    return product


@app.put("/api/products/{product_id}")
def update_product(
    product_id: int,
    body: SalesProductUpdate,
    _user: dict[str, Any] = Depends(get_current_user),
):
    updates: list[str] = []
    params: list[Any] = []

    for field in ("name", "sku", "unit", "notes"):
        val = getattr(body, field)
        if val is not None:
            updates.append(f"{field} = %s")
            params.append(val.strip())

    if body.min_stock is not None:
        updates.append("min_stock = %s")
        params.append(body.min_stock)
    if body.extra_cost is not None:
        updates.append("extra_cost = %s")
        params.append(body.extra_cost)
    if body.sale_price is not None:
        updates.append("sale_price = %s")
        params.append(body.sale_price)
    if body.custom_fields is not None:
        updates.append("custom_fields = %s")
        params.append(Jsonb(_clean_custom_fields(body.custom_fields)))

    cat_touched = "category_id" in body.model_fields_set or "category" in body.model_fields_set

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM sales_products WHERE id = %s", (product_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Satış ürünü bulunamadı.")

            if cat_touched:
                resolved_cat_id, resolved_cat_path = _resolve_product_category(cur, body.category_id, body.category)
                updates.append("category_id = %s")
                params.append(resolved_cat_id)
                updates.append("category = %s")
                params.append(resolved_cat_path)

            if updates:
                params.append(product_id)
                cur.execute(
                    f"UPDATE sales_products SET {', '.join(updates)} WHERE id = %s",
                    params,
                )

            if body.ingredients is not None:
                _replace_product_ingredients(cur, product_id, body.ingredients)
        conn.commit()
        return _fetch_product_full(conn, product_id)


@app.delete("/api/products/{product_id}")
def delete_product(product_id: int, _user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM sales_products WHERE id = %s RETURNING id", (product_id,))
            deleted = cur.fetchone()
        conn.commit()
    if not deleted:
        raise HTTPException(status_code=404, detail="Satış ürünü bulunamadı.")
    return {"message": "Satış ürünü silindi."}


@app.post("/api/products/{product_id}/stock-action", status_code=status.HTTP_201_CREATED)
def apply_product_stock_action(
    product_id: int,
    body: ProductStockActionCreate,
    user: dict[str, Any] = Depends(get_current_user),
):
    action = body.action_type
    qty = round(float(body.quantity), 3)
    if action != "adjust" and qty <= 0:
        raise HTTPException(status_code=400, detail="Miktar 0'dan büyük olmalıdır.")

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, name, unit, stock_qty, extra_cost, sale_price
                FROM sales_products
                WHERE id = %s
                FOR UPDATE
                """,
                (product_id,),
            )
            prod = cur.fetchone()
            if not prod:
                raise HTTPException(status_code=404, detail="Satış ürünü bulunamadı.")

            prev_qty = float(prod["stock_qty"])
            unit_label = prod["unit"]
            prod_name = prod["name"]
            note_clean = body.note.strip()

            # Anlık birim maliyeti hesapla (snapshot için)
            ings = _fetch_ingredients_for_products(cur, [product_id]).get(product_id, [])
            enriched_before = _enrich_product(prod, ings)
            unit_cost_snap = enriched_before["unit_cost"]
            sale_price_snap = enriched_before["sale_price"]

            affected_rm = False
            if action == "produce":
                new_qty = round(prev_qty + qty, 3)
                if body.affect_raw_materials:
                    rm_note = f"Üretim: {prod_name} (+{qty:g} {unit_label})"
                    if note_clean:
                        rm_note += f" • {note_clean}"
                    affected_rm = _apply_bom_raw_materials_delta(
                        cur, product_id, qty, "out", rm_note, user["id"]
                    )
            elif action == "return_materials":
                if prev_qty + 1e-6 < qty:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Mevcut ürün stoğu yetersiz (Stok: {prev_qty:g} {unit_label}, İade/İptal: {qty:g} {unit_label}).",
                    )
                new_qty = max(0.0, round(prev_qty - qty, 3))
                if body.affect_raw_materials:
                    rm_note = f"Üretim iptali / Ham madde iadesi: {prod_name} (-{qty:g} {unit_label})"
                    if note_clean:
                        rm_note += f" • {note_clean}"
                    affected_rm = _apply_bom_raw_materials_delta(
                        cur, product_id, qty, "in", rm_note, user["id"]
                    )
            elif action == "sale":
                if body.affect_raw_materials:
                    # Sipariş üzerine satış: ham maddeden direkt düş, varsa hazır stoktan da düş
                    rm_note = f"Satış (ham maddeden düşüldü): {prod_name} ({qty:g} {unit_label})"
                    if note_clean:
                        rm_note += f" • {note_clean}"
                    affected_rm = _apply_bom_raw_materials_delta(
                        cur, product_id, qty, "out", rm_note, user["id"]
                    )
                    new_qty = max(0.0, round(prev_qty - qty, 3))
                else:
                    if prev_qty + 1e-6 < qty:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"Yetersiz ürün stoğu (Mevcut: {prev_qty:g} {unit_label}). "
                                "Önce üretim yapabilir veya 'Ham maddelerden direkt düş' seçeneğini işaretleyebilirsiniz."
                            ),
                        )
                    new_qty = max(0.0, round(prev_qty - qty, 3))
            else:  # adjust
                new_qty = qty

            cur.execute("UPDATE sales_products SET stock_qty = %s WHERE id = %s", (new_qty, product_id))
            cur.execute(
                """
                INSERT INTO product_movements (
                    product_id, action_type, quantity, previous_qty, new_qty,
                    affected_raw_materials, unit_cost_snapshot, sale_price_snapshot, note, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    product_id,
                    action,
                    qty,
                    prev_qty,
                    new_qty,
                    affected_rm,
                    unit_cost_snap,
                    sale_price_snap,
                    note_clean,
                    user["id"],
                ),
            )
        conn.commit()
        return _fetch_product_full(conn, product_id)


# ---------------------------------------------------------------------------
# Web Arayüzü (SPA Giriş Noktası)
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
def serve_index():
    index_path = STATIC_DIR / "index.html"
    if not index_path.exists():
        return {"message": "Harbor API çalışıyor. Web arayüzü dosyaları bekleniyor."}
    return FileResponse(str(index_path))
