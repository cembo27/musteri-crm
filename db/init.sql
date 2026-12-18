-- Müşteri CRM — PostgreSQL 16 Veritabanı Şeması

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
