"""Müşteri CRM — Gerçek PostgreSQL üzerinde uçtan uca API doğrulama testi."""

import io
import json
import os
import urllib.error
import urllib.request

BASE_URL = os.getenv("CRM_BASE_URL", "http://127.0.0.1:8000")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@ornek.com")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "Degistirin123!")


def req(method: str, path: str, body=None, token: str | None = None, raw_body: bytes | None = None, content_type: str | None = None):
    url = f"{BASE_URL}{path}"
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = raw_body
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    elif content_type:
        headers["Content-Type"] = content_type

    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            raw = resp.read()
            ctype = resp.headers.get("Content-Type", "")
            parsed = json.loads(raw.decode("utf-8")) if "application/json" in ctype else raw.decode("utf-8-sig")
            return resp.status, parsed
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        return exc.code, raw


def main():
    # 1. Sağlık kontrolü
    code, body = req("GET", "/api/health")
    assert code == 200 and body["database"] == "postgresql", f"Health failed: {code} {body}"

    # 2. Yetkisiz erişim reddedilmeli
    code, _ = req("GET", "/api/customers")
    assert code == 401, f"Expected 401, got {code}"

    # 3. Giriş yap
    code, login = req("POST", "/api/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert code == 200 and "access_token" in login, f"Login failed: {code} {login}"
    token = login["access_token"]

    # 4. Etiket oluştur
    code, tag = req("POST", "/api/tags", {"name": "Kurumsal Test", "color": "#0f766e"}, token=token)
    assert code == 201, f"Tag create failed: {code} {tag}"
    tag_id = tag["id"]

    # 5. Dinamik JSONB özel alanlı müşteri oluştur
    code, cust = req(
        "POST",
        "/api/customers",
        {
            "full_name": "Zeynep Kaya",
            "company": "Kaya Mühendislik",
            "email": "zeynep@kaya.com.tr",
            "phone": "+90 532 111 22 33",
            "city": "İstanbul",
            "address": "Kadıköy, İstanbul",
            "status": "vip",
            "tag_ids": [tag_id],
            "custom_fields": {"Vergi No": "1234567890", "Sektör": "Enerji"},
        },
        token=token,
    )
    assert code == 201 and cust["custom_fields"]["Vergi No"] == "1234567890", f"Customer create failed: {code} {cust}"
    cid = cust["id"]

    # 6. JSONB özel alan üzerinden arama
    code, listed = req("GET", "/api/customers?q=1234567890", token=token)
    assert code == 200 and listed["total"] == 1 and listed["items"][0]["id"] == cid, f"JSONB search failed: {listed}"

    # 7. Müşteri güncelle
    code, updated = req("PUT", f"/api/customers/{cid}", {"city": "Ankara", "status": "active"}, token=token)
    assert code == 200 and updated["city"] == "Ankara" and updated["status"] == "active", f"Update failed: {updated}"

    # 8. Görüşme notu ve hatırlatma ekle
    code, note = req(
        "POST",
        f"/api/customers/{cid}/notes",
        {
            "note_type": "call",
            "content": "Yıllık bakım sözleşmesi için geri dönüş yapılacak.",
            "remind_at": "2026-12-25T10:00:00Z",
        },
        token=token,
    )
    assert code == 201, f"Note create failed: {code} {note}"
    note_id = note["id"]

    # 9. İstatistik ve hatırlatma kontrolü
    code, stats = req("GET", "/api/stats", token=token)
    assert code == 200 and any(r["id"] == note_id for r in stats["upcoming_reminders"]), f"Stats failed: {stats}"

    # 10. CSV dışa aktarma
    code, csv_text = req("GET", "/api/customers/export/csv", token=token)
    assert code == 200 and "Zeynep Kaya" in csv_text and "Vergi No" in csv_text, f"CSV export failed: {code}"

    # 11. Arşivle (soft delete) -> Geri yükle -> Kalıcı sil
    code, _ = req("DELETE", f"/api/customers/{cid}", token=token)
    assert code == 200
    code, archived_list = req("GET", "/api/customers?archived=true", token=token)
    assert code == 200 and any(x["id"] == cid for x in archived_list["items"])

    code, restored = req("POST", f"/api/customers/{cid}/restore", token=token)
    assert code == 200 and restored["deleted_at"] is None

    code, _ = req("DELETE", f"/api/customers/{cid}?permanent=true", token=token)
    assert code == 200

    # 12. Etiket temizliği
    code, _ = req("DELETE", f"/api/tags/{tag_id}", token=token)
    assert code == 200

    # 13. Ham Madde Kategorileri (varsayılan tohum + CRUD + yeniden adlandırma kaskadı)
    code, cats = req("GET", "/api/material-categories", token=token)
    assert code == 200 and len(cats) >= 6, f"Default material categories missing: {code} {cats}"
    cat_names = {c["name"] for c in cats}
    assert {"Yağlar", "Kostik / Alkali", "Esans & Uçucu Yağlar"}.issubset(cat_names), f"Unexpected categories: {cat_names}"

    code, custom_cat = req(
        "POST",
        "/api/material-categories",
        {"name": "Test Botanik Özüt", "kind": "additive", "color": "#15803d"},
        token=token,
    )
    assert code == 201 and custom_cat["name"] == "Test Botanik Özüt", f"Category create failed: {code} {custom_cat}"
    custom_cat_id = custom_cat["id"]

    # 14. Ham Madde Stok CRUD + Kategori Kaskadı + Stok Hareketleri + Overview testi
    code, mat = req(
        "POST",
        "/api/materials",
        {
            "name": "Soğuk Sıkım Zeytinyağı",
            "sku": "YAG-001",
            "category": "Test Botanik Özüt",
            "unit": "kg",
            "quantity": 100,
            "min_stock": 25,
            "unit_cost": 185.5,
            "supplier": "Ege Yağları",
            "location": "Depo A - Raf 2",
            "custom_fields": {"Asitlik": "0.8"},
        },
        token=token,
    )
    assert code == 201 and mat["quantity"] == 100 and mat["stock_status"] == "ok", f"Material create failed: {code} {mat}"
    mid = mat["id"]

    # Kategori adını değiştir -> bağlı ham maddenin kategorisi de güncellenmeli
    code, renamed_cat = req(
        "PATCH",
        f"/api/material-categories/{custom_cat_id}",
        {"name": "Test Botanik Yenilendi", "kind": "oil"},
        token=token,
    )
    assert code == 200 and renamed_cat["name"] == "Test Botanik Yenilendi", f"Category rename failed: {code} {renamed_cat}"
    code, mat_renamed = req("GET", f"/api/materials/{mid}", token=token)
    assert code == 200 and mat_renamed["category"] == "Test Botanik Yenilendi", f"Category cascade failed: {mat_renamed}"

    # Stok çıkışı ile kritik eşiğe düşür (100 - 80 = 20 <= 25)
    code, moved = req(
        "POST",
        f"/api/materials/{mid}/movements",
        {"movement_type": "out", "quantity": 80, "note": "Üretim hattına verildi"},
        token=token,
    )
    assert code == 201 and moved["quantity"] == 20 and moved["stock_status"] == "low", f"Stock out failed: {code} {moved}"

    # Yetersiz stok koruması (20'den 50 çıkılamamalı)
    code, _ = req("POST", f"/api/materials/{mid}/movements", {"movement_type": "out", "quantity": 50}, token=token)
    assert code == 400, f"Expected 400 for insufficient stock, got {code}"

    # Ana sayfa overview endpoint doğrulaması
    code, ov = req("GET", "/api/overview", token=token)
    assert code == 200 and ov["inventory"]["counts"]["low_stock_count"] >= 1, f"Overview failed: {code} {ov}"

    # Ham madde CSV dışa aktarma
    code, mat_csv = req("GET", "/api/materials/export/csv", token=token)
    assert code == 200 and "Soğuk Sıkım Zeytinyağı" in mat_csv, f"Material CSV failed: {code}"

    # 15. Sabun Üretimi SAP hesaplama + Kategori + Otomatik Stok Düşme testi (20 kg'dan 1000 g = 1 kg düşsün)
    code, batch = req(
        "POST",
        "/api/soap/batches",
        {
            "name": "Test Lavanta Zeytinyağlı Sabun",
            "category": "Esanslı / Aromaterapi",
            "lye_type": "NaOH",
            "superfat_pct": 5,
            "water_pct": 33,
            "cure_loss_pct": 12,
            "bar_weight_g": 100,
            "ingredients": [
                {
                    "role": "oil",
                    "name": "Zeytinyağı",
                    "category": "Yağlar",
                    "grams": 1000,
                    "sap_naoh": 0.135,
                    "material_id": mid,
                    "unit_cost_per_kg": 185.5,
                },
                {
                    "role": "additive",
                    "name": "Lavanta Esansı",
                    "category": "Esans & Uçucu Yağlar",
                    "grams": 25,
                    "unit_cost_per_kg": 900,
                },
            ],
            "deduct_from_stock": True,
            "notes": "Test üretimi",
        },
        token=token,
    )
    assert code == 201 and batch["deducted_from_stock"] is True and batch["bar_count"] > 0 and batch["category"] == "Esanslı / Aromaterapi", f"Soap batch failed: {code} {batch}"
    # 1000g * 0.135 * 0.95 = 128.25g NaOH
    assert abs(batch["lye_g"] - 128.25) < 0.05, f"Unexpected lye_g: {batch['lye_g']}"

    # Sabun kategorisi filtreleme testi
    import urllib.parse
    q_cat = urllib.parse.quote("Esanslı / Aromaterapi")
    code, filtered_batches = req("GET", f"/api/soap/batches?category={q_cat}", token=token)
    assert code == 200 and any(b["id"] == batch["id"] for b in filtered_batches["items"]), f"Soap category filter failed: {filtered_batches}"

    # Stok 20 kg -> 19 kg olmuş olmalı
    code, mat_after = req("GET", f"/api/materials/{mid}", token=token)
    assert code == 200 and abs(mat_after["quantity"] - 19.0) < 0.01, f"Stock not deducted: {mat_after}"

    # Temizlik
    code, _ = req("DELETE", f"/api/soap/batches/{batch['id']}", token=token)
    assert code == 200
    code, _ = req("DELETE", f"/api/materials/{mid}", token=token)
    assert code == 200
    code, _ = req("DELETE", f"/api/material-categories/{custom_cat_id}", token=token)
    assert code == 200

    # 16. Web arayüzü HTML doğrulama
    code, html = req("GET", "/")
    assert code == 200 and "Harbor" in html and "Sabun Üretimi" in html and "mat-category-modal" in html, f"Index page failed: {code}"

    print("TÜM UÇTAN UCA POSTGRESQL API TESTLERİ BAŞARIYLA GEÇTİ!")


if __name__ == "__main__":
    main()
