-- Harbor — PostgreSQL 16 Veritabanı Şeması (Müşteriler + Ham Madde Stok)

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Kullanıcılar (Yetkilendirme ve çoklu cihaz güvenli erişimi)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Müşteriler (İlişkisel temel alanlar + esnek JSONB özel alanlar)
CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    full_name TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('lead', 'active', 'vip', 'inactive')),
    custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Etiketler
CREATE TABLE IF NOT EXISTS tags (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#0f766e',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Müşteri - Etiket ilişkisi (Çoka-çok)
CREATE TABLE IF NOT EXISTS customer_tags (
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (customer_id, tag_id)
);

-- Müşteri notları, görüşme geçmişi ve hatırlatmalar
CREATE TABLE IF NOT EXISTS customer_notes (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note_type TEXT NOT NULL DEFAULT 'note' CHECK (note_type IN ('note', 'call', 'meeting', 'email', 'task')),
    content TEXT NOT NULL,
    remind_at TIMESTAMPTZ DEFAULT NULL,
    is_done BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===========================================================================
-- Ham Madde Stok Modülü
-- ===========================================================================
CREATE TABLE IF NOT EXISTS raw_materials (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    sku TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'kg',
    quantity NUMERIC(14, 3) NOT NULL DEFAULT 0,
    min_stock NUMERIC(14, 3) NOT NULL DEFAULT 0,
    unit_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    supplier TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_movements (
    id SERIAL PRIMARY KEY,
    material_id INTEGER NOT NULL REFERENCES raw_materials(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out', 'adjust')),
    quantity NUMERIC(14, 3) NOT NULL,
    previous_qty NUMERIC(14, 3) NOT NULL,
    new_qty NUMERIC(14, 3) NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performans ve Arama İndeksleri
CREATE INDEX IF NOT EXISTS idx_customers_deleted_at ON customers (deleted_at);
CREATE INDEX IF NOT EXISTS idx_customers_status ON customers (status);
CREATE INDEX IF NOT EXISTS idx_customers_updated_at ON customers (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_customers_custom_fields_gin ON customers USING GIN (custom_fields);
CREATE INDEX IF NOT EXISTS idx_customers_trgm_search ON customers USING GIN (
    (full_name || ' ' || company || ' ' || email || ' ' || phone || ' ' || city) gin_trgm_ops
);

CREATE INDEX IF NOT EXISTS idx_customer_notes_customer_id ON customer_notes (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_notes_remind_at ON customer_notes (remind_at) WHERE remind_at IS NOT NULL AND is_done = FALSE;

CREATE INDEX IF NOT EXISTS idx_raw_materials_category ON raw_materials (category);
CREATE INDEX IF NOT EXISTS idx_raw_materials_updated_at ON raw_materials (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_raw_materials_custom_fields_gin ON raw_materials USING GIN (custom_fields);
CREATE INDEX IF NOT EXISTS idx_raw_materials_trgm_search ON raw_materials USING GIN (
    (name || ' ' || sku || ' ' || category || ' ' || supplier || ' ' || location) gin_trgm_ops
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_material_id ON stock_movements (material_id, created_at DESC);

-- ===========================================================================
-- Ham Madde & Ambalaj Kategorileri (Çok Seviyeli Hiyerarşik Ağaç)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS material_categories (
    id SERIAL PRIMARY KEY,
    parent_id INTEGER REFERENCES material_categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'general' CHECK (kind IN ('oil', 'lye', 'fragrance', 'additive', 'packaging', 'general')),
    color TEXT NOT NULL DEFAULT '#0f766e',
    sort_order INTEGER NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE material_categories ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES material_categories(id) ON DELETE CASCADE;
ALTER TABLE material_categories DROP CONSTRAINT IF EXISTS material_categories_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_material_categories_parent_name
    ON material_categories (COALESCE(parent_id, 0), LOWER(name));
CREATE INDEX IF NOT EXISTS idx_material_categories_parent_id ON material_categories (parent_id);

ALTER TABLE raw_materials ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES material_categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_raw_materials_category_id ON raw_materials (category_id);

-- Tek seferlik başlangıç veri aktarımları (tekrar çalışmayı önler)
CREATE TABLE IF NOT EXISTS seed_history (
    seed_key TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ===========================================================================
-- Sabun Üretim & Reçete Hesaplama Kayıtları
-- ===========================================================================
CREATE TABLE IF NOT EXISTS soap_batches (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    lye_type TEXT NOT NULL DEFAULT 'NaOH' CHECK (lye_type IN ('NaOH', 'KOH')),
    superfat_pct NUMERIC(5, 2) NOT NULL DEFAULT 5,
    water_pct NUMERIC(5, 2) NOT NULL DEFAULT 33,
    cure_loss_pct NUMERIC(5, 2) NOT NULL DEFAULT 12,
    bar_weight_g NUMERIC(10, 2) NOT NULL DEFAULT 100,
    total_oil_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    lye_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    water_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    additives_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    wet_weight_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    cured_weight_g NUMERIC(14, 2) NOT NULL DEFAULT 0,
    bar_count INTEGER NOT NULL DEFAULT 0,
    total_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    cost_per_bar NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
    deducted_from_stock BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE soap_batches ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_soap_batches_created_at ON soap_batches (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_soap_batches_category ON soap_batches (category);

-- ===========================================================================
-- Satış Ürünleri Modülü (4 Seviyeli Kategori Ağacı + Reçete / BOM + Stok Senkronizasyonu)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS product_categories (
    id SERIAL PRIMARY KEY,
    parent_id INTEGER REFERENCES product_categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0f766e',
    sort_order INTEGER NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_categories_parent_name
    ON product_categories (COALESCE(parent_id, 0), LOWER(name));
CREATE INDEX IF NOT EXISTS idx_product_categories_parent_id ON product_categories (parent_id);

CREATE TABLE IF NOT EXISTS sales_products (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    sku TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES product_categories(id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'adet',
    stock_qty NUMERIC(14, 3) NOT NULL DEFAULT 0,
    min_stock NUMERIC(14, 3) NOT NULL DEFAULT 0,
    extra_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
    sale_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_ingredients (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES sales_products(id) ON DELETE CASCADE,
    material_id INTEGER REFERENCES raw_materials(id) ON DELETE SET NULL,
    material_name TEXT NOT NULL DEFAULT '',
    quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'gr',
    sort_order INTEGER NOT NULL DEFAULT 10
);

CREATE TABLE IF NOT EXISTS product_movements (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES sales_products(id) ON DELETE CASCADE,
    action_type TEXT NOT NULL CHECK (action_type IN ('produce', 'sale', 'return_materials', 'adjust')),
    quantity NUMERIC(14, 3) NOT NULL,
    previous_qty NUMERIC(14, 3) NOT NULL,
    new_qty NUMERIC(14, 3) NOT NULL,
    affected_raw_materials BOOLEAN NOT NULL DEFAULT FALSE,
    unit_cost_snapshot NUMERIC(14, 2) NOT NULL DEFAULT 0,
    sale_price_snapshot NUMERIC(14, 2) NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_products_category_id ON sales_products (category_id);
CREATE INDEX IF NOT EXISTS idx_sales_products_updated_at ON sales_products (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_ingredients_product_id ON product_ingredients (product_id, sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_product_ingredients_material_id ON product_ingredients (material_id);
CREATE INDEX IF NOT EXISTS idx_product_movements_product_id ON product_movements (product_id, created_at DESC);

-- updated_at otomatik güncelleme tetikleyicisi
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_customers_updated_at ON customers;
CREATE TRIGGER trg_customers_updated_at
BEFORE UPDATE ON customers
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_raw_materials_updated_at ON raw_materials;
CREATE TRIGGER trg_raw_materials_updated_at
BEFORE UPDATE ON raw_materials
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_sales_products_updated_at ON sales_products;
CREATE TRIGGER trg_sales_products_updated_at
BEFORE UPDATE ON sales_products
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
