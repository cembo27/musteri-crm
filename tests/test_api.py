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

    # 13. Ham Madde & Ambalaj Hiyerarşik Kategorileri (2 ana grup + 3 seviye + kaskad + filtre)
    code, cats = req("GET", "/api/material-categories", token=token)
    assert code == 200 and len(cats) == 39, f"Expected 39 default hierarchical categories, got {code} ({len(cats) if isinstance(cats, list) else cats})"
    roots = [c for c in cats if c["parent_id"] is None]
    assert [r["name"] for r in roots] == ["Ham Maddeler", "Ambalajlar"], f"Unexpected roots: {roots}"
    paths = {c["full_path"]: c for c in cats}
    required_paths = [
        "Ham Maddeler > Yağlar > Sıvı Yağlar",
        "Ham Maddeler > Yağlar > Uçucu (Aromatik) Yağlar",
        "Ham Maddeler > Esanslar > Lüks Sabun Parfümleri",
        "Ham Maddeler > Renklendiriciler > Mikalar",
        "Ham Maddeler > Renklendiriciler > Diğer",
        "Ham Maddeler > Bitkisel Doğal Aktifler > Bitki Jelleri",
        "Ham Maddeler > Hayvansal Doğal Aktifler > Hayvansal Kremalar",
        "Ham Maddeler > Sentetik Aktifler > Mineraller",
        "Ham Maddeler > Mineraller > Kristal Mineraller",
        "Ham Maddeler > Mineraller > Diğer",
        "Ham Maddeler > Diğer",
        "Ambalajlar > Etiketler",
        "Ambalajlar > Cam Ambalajlar",
    ]
    for rp in required_paths:
        assert rp in paths, f"Missing category path: {rp}"

    hm_root = paths["Ham Maddeler"]
    ambalaj_root = paths["Ambalajlar"]
    yaglar_cat = paths["Ham Maddeler > Yağlar"]

    # RM_LIST.xlsx başlangıç kataloğu doğrulaması (314 Ham Madde + 24 Ambalaj = 338)
    assert hm_root["material_count"] >= 314, f"Expected >=314 Ham Maddeler items, got {hm_root['material_count']}"
    assert ambalaj_root["material_count"] >= 24, f"Expected >=24 Ambalajlar items, got {ambalaj_root['material_count']}"
    code, sivi_yaglar = req("GET", f"/api/materials?category_id={paths['Ham Maddeler > Yağlar > Sıvı Yağlar']['id']}", token=token)
    assert code == 200 and any(x["name"] == "Tatlı Badem yağı" for x in sivi_yaglar["items"]), "RM_LIST oil seed missing"
    code, etiketler = req("GET", f"/api/materials?category_id={paths['Ambalajlar > Etiketler']['id']}", token=token)
    assert code == 200 and any(x["sku"] == "PACK000" for x in etiketler["items"]), "RM_LIST packaging seed missing"

    code, custom_cat = req(
        "POST",
        "/api/material-categories",
        {"name": "Test Soğuk Sıkım Alt", "parent_id": yaglar_cat["id"], "kind": "oil", "color": "#d97706"},
        token=token,
    )
    assert code == 201 and custom_cat["full_path"] == "Ham Maddeler > Yağlar > Test Soğuk Sıkım Alt", f"Category create failed: {code} {custom_cat}"
    custom_cat_id = custom_cat["id"]

    # Döngü koruması: kategori kendi üst kategorisi olamaz
    code, _ = req("PATCH", f"/api/material-categories/{custom_cat_id}", {"parent_id": custom_cat_id}, token=token)
    assert code == 400, f"Expected 400 for self-parent cycle, got {code}"

    # 14. Ham Madde Stok CRUD + Hiyerarşik Filtre + Kategori Kaskadı + Stok Hareketleri
    code, mat = req(
        "POST",
        "/api/materials",
        {
            "name": "Soğuk Sıkım Zeytinyağı",
            "sku": "YAG-001",
            "category_id": custom_cat_id,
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
    assert code == 201 and mat["quantity"] == 100 and mat["stock_status"] == "ok" and mat["category"] == "Ham Maddeler > Yağlar > Test Soğuk Sıkım Alt", f"Material create failed: {code} {mat}"
    mid = mat["id"]

    # Üst grup filtreleme (Ham Maddeler & Yağlar eşleşmeli, Ambalajlar eşleşmemeli)
    code, hm_list = req("GET", f"/api/materials?category_id={hm_root['id']}", token=token)
    assert code == 200 and any(x["id"] == mid for x in hm_list["items"]), f"Root ancestor filter failed: {hm_list}"
    code, yag_list = req("GET", f"/api/materials?category_id={yaglar_cat['id']}", token=token)
    assert code == 200 and any(x["id"] == mid for x in yag_list["items"]), f"Mid ancestor filter failed: {yag_list}"
    code, amb_list = req("GET", f"/api/materials?category_id={ambalaj_root['id']}", token=token)
    assert code == 200 and not any(x["id"] == mid for x in amb_list["items"]), f"Disjoint root filter failed: {amb_list}"

    # Kategori adını değiştir -> bağlı ham maddenin tam yolu da güncellenmeli
    code, renamed_cat = req(
        "PATCH",
        f"/api/material-categories/{custom_cat_id}",
        {"name": "Test Soğuk Sıkım Yenilendi", "kind": "oil"},
        token=token,
    )
    assert code == 200 and renamed_cat["full_path"] == "Ham Maddeler > Yağlar > Test Soğuk Sıkım Yenilendi", f"Category rename failed: {code} {renamed_cat}"
    code, mat_renamed = req("GET", f"/api/materials/{mid}", token=token)
    assert code == 200 and mat_renamed["category"] == "Ham Maddeler > Yağlar > Test Soğuk Sıkım Yenilendi", f"Category cascade failed: {mat_renamed}"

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

    # 16. Satış Ürünleri: 4 Seviyeli Kategori Ağacı + Reçete (BOM) Maliyeti + Ham Madde Stok Senkronizasyonu
    code, pcats = req("GET", "/api/product-categories", token=token)
    assert code == 200 and len(pcats) == 26, f"Expected 26 product categories, got {code} ({len(pcats) if isinstance(pcats, list) else pcats})"
    proots = [c for c in pcats if c["parent_id"] is None]
    assert [r["name"] for r in proots] == [
        "Sabunlar",
        "Şampuanlar",
        "Yağlar, Balmlar",
        "Renkli Doğal Kozmetik",
        "Mistler ve Parfümler",
    ], f"Unexpected product roots: {[r['name'] for r in proots]}"
    ppaths = {c["full_path"]: c for c in pcats}
    required_pcat_paths = [
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > 4 Mevsim Duş Sabunları",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > İlkbahar Sabun Serisi",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > Yaz Sabun Serisi",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > Kış Sabun Serisi",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > Sonbahar Sabun Serisi",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > Özel Günler Sabun Serisi (Sevgililer, Anneler Günü, Yılbaşı)",
        "Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > Gezegen (Küre) Sabun Serisi",
        "Sabunlar > Sıvı Sabunlar",
        "Şampuanlar > Katı Şampuanlar",
        "Şampuanlar > Sıvı Şampuanlar",
        "Yağlar, Balmlar > Vücut Yağları",
        "Yağlar, Balmlar > Saç Bakım Yağları",
        "Yağlar, Balmlar > Vücut Bakım Balmları",
        "Yağlar, Balmlar > Vücut Bakım Butterları",
        "Yağlar, Balmlar > Dudak Bakım Balmları",
        "Renkli Doğal Kozmetik > Renkli Dudak Balmları",
        "Renkli Doğal Kozmetik > Renkli Yanak, Dudak Balmları",
        "Mistler ve Parfümler > Body Mist",
        "Mistler ve Parfümler > Hair Mist",
    ]
    for rp in required_pcat_paths:
        assert rp in ppaths, f"Missing product category path: {rp}"

    # Seed edilmiş iki ham maddeyi bul (Tatlı Badem yağı [kg] ve PACK000 Etiket [adet])
    oil_mat = next(x for x in sivi_yaglar["items"] if x["name"] == "Tatlı Badem yağı")
    lbl_mat = next(x for x in etiketler["items"] if x["sku"] == "PACK000")
    orig_oil_qty = float(oil_mat["quantity"])
    orig_lbl_qty = float(lbl_mat["quantity"])
    oil_unit_cost = float(oil_mat["unit_cost"])
    lbl_unit_cost = float(lbl_mat["unit_cost"])

    # 4. seviye kategori altında reçeteli satış ürünü oluştur (50 gr yağ + 1 adet etiket + 4.80 TL ek maliyet)
    target_pcat = ppaths["Sabunlar > Katı Sabunlar > Vücut Bakım Sabunları > 4 Mevsim Duş Sabunları"]
    expected_mat_cost = round(0.05 * oil_unit_cost + 1.0 * lbl_unit_cost, 2)
    expected_unit_cost = round(expected_mat_cost + 4.8, 2)
    code, prod = req(
        "POST",
        "/api/products",
        {
            "name": "Test 4 Mevsim Bademli Duş Sabunu",
            "sku": "SBN-4M-TEST",
            "category_id": target_pcat["id"],
            "unit": "adet",
            "stock_qty": 0,
            "min_stock": 5,
            "extra_cost": 4.8,
            "sale_price": 120.0,
            "ingredients": [
                {"material_id": oil_mat["id"], "quantity": 50, "unit": "gr", "note": "Baz yağ"},
                {"material_id": lbl_mat["id"], "quantity": 1, "unit": "adet", "note": "Ön etiket"},
            ],
            "notes": "API test ürünü",
        },
        token=token,
    )
    assert code == 201, f"Product create failed: {code} {prod}"
    pid = prod["id"]
    assert abs(prod["materials_cost"] - expected_mat_cost) < 0.02, f"Unexpected materials_cost: {prod}"
    assert abs(prod["unit_cost"] - expected_unit_cost) < 0.02, f"Unexpected unit_cost: {prod}"
    assert abs(prod["profit_per_unit"] - round(120.0 - expected_unit_cost, 2)) < 0.02, f"Unexpected profit: {prod}"
    assert prod["category"] == target_pcat["full_path"], f"Unexpected category path: {prod['category']}"
    assert len(prod["ingredients"]) == 2, f"Missing BOM ingredients: {prod}"

    # Hiyerarşik üst kategori filtreleme (Sabunlar ve Katı Sabunlar eşleşmeli, Şampuanlar eşleşmemeli)
    code, sabun_prods = req("GET", f"/api/products?category_id={ppaths['Sabunlar']['id']}", token=token)
    assert code == 200 and any(p["id"] == pid for p in sabun_prods["items"]), f"Root product filter failed: {sabun_prods}"
    code, kati_prods = req("GET", f"/api/products?category_id={ppaths['Sabunlar > Katı Sabunlar']['id']}", token=token)
    assert code == 200 and any(p["id"] == pid for p in kati_prods["items"]), f"Mid product filter failed: {kati_prods}"
    code, sampuan_prods = req("GET", f"/api/products?category_id={ppaths['Şampuanlar']['id']}", token=token)
    assert code == 200 and not any(p["id"] == pid for p in sampuan_prods["items"]), f"Disjoint product filter failed: {sampuan_prods}"

    # Üretim yap (4 adet) -> Tatlı Badem yağı -0.2 kg, Etiket -4 adet düşmeli
    code, after_prod = req(
        "POST",
        f"/api/products/{pid}/stock-action",
        {"action_type": "produce", "quantity": 4, "affect_raw_materials": True, "note": "Test parti üretimi"},
        token=token,
    )
    assert code == 201 and after_prod["stock_qty"] == 4, f"Produce failed: {code} {after_prod}"
    code, oil_now = req("GET", f"/api/materials/{oil_mat['id']}", token=token)
    code2, lbl_now = req("GET", f"/api/materials/{lbl_mat['id']}", token=token)
    assert code == 200 and abs(oil_now["quantity"] - round(orig_oil_qty - 0.2, 3)) < 0.002, f"Oil not deducted: {oil_now['quantity']} vs {orig_oil_qty - 0.2}"
    assert code2 == 200 and abs(lbl_now["quantity"] - round(orig_lbl_qty - 4, 3)) < 0.002, f"Label not deducted: {lbl_now['quantity']} vs {orig_lbl_qty - 4}"

    # Yetersiz ham madde koruması (10000 adet üretmeye çalış -> 400)
    code, _ = req(
        "POST",
        f"/api/products/{pid}/stock-action",
        {"action_type": "produce", "quantity": 10000, "affect_raw_materials": True},
        token=token,
    )
    assert code == 400, f"Expected 400 for insufficient raw material, got {code}"

    # İptal / Ham Madde İade (4 adet) -> Ürün 0'a, ham maddeler tam başlangıç değerine dönmeli
    code, after_ret = req(
        "POST",
        f"/api/products/{pid}/stock-action",
        {"action_type": "return_materials", "quantity": 4, "affect_raw_materials": True, "note": "Test iadesi"},
        token=token,
    )
    assert code == 201 and after_ret["stock_qty"] == 0, f"Return materials failed: {code} {after_ret}"
    code, oil_restored = req("GET", f"/api/materials/{oil_mat['id']}", token=token)
    code2, lbl_restored = req("GET", f"/api/materials/{lbl_mat['id']}", token=token)
    assert code == 200 and abs(oil_restored["quantity"] - orig_oil_qty) < 0.002, f"Oil not restored: {oil_restored['quantity']} vs {orig_oil_qty}"
    assert code2 == 200 and abs(lbl_restored["quantity"] - orig_lbl_qty) < 0.002, f"Label not restored: {lbl_restored['quantity']} vs {orig_lbl_qty}"

    # Manuel sayım (2 adet) -> Satış çıkışı (1 adet, ham maddeye dokunmadan) -> Ürün stoğu 1 adet
    code, after_adj = req(
        "POST",
        f"/api/products/{pid}/stock-action",
        {"action_type": "adjust", "quantity": 2, "affect_raw_materials": False, "note": "Sayım"},
        token=token,
    )
    assert code == 201 and after_adj["stock_qty"] == 2, f"Adjust failed: {code} {after_adj}"
    code, after_sale = req(
        "POST",
        f"/api/products/{pid}/stock-action",
        {"action_type": "sale", "quantity": 1, "affect_raw_materials": False, "note": "Mağaza satışı"},
        token=token,
    )
    assert code == 201 and after_sale["stock_qty"] == 1, f"Sale failed: {code} {after_sale}"

    # Overview ve CSV dışa aktarma doğrulaması
    code, ov2 = req("GET", "/api/overview", token=token)
    assert code == 200 and ov2["products"]["counts"]["total_products"] >= 1, f"Overview products missing: {ov2}"
    code, prod_csv = req("GET", "/api/products/export/csv", token=token)
    assert code == 200 and "Test 4 Mevsim Bademli Duş Sabunu" in prod_csv and "Tatlı Badem yağı" in prod_csv, f"Product CSV failed: {code}"

    # Özel ürün kategorisi ekleme + döngü koruması + silme
    code, custom_pcat = req(
        "POST",
        "/api/product-categories",
        {"name": "Test Özel Seri", "parent_id": ppaths["Mistler ve Parfümler"]["id"], "color": "#0284c7"},
        token=token,
    )
    assert code == 201 and custom_pcat["full_path"] == "Mistler ve Parfümler > Test Özel Seri", f"Custom pcat failed: {code} {custom_pcat}"
    code, _ = req("PATCH", f"/api/product-categories/{custom_pcat['id']}", {"parent_id": custom_pcat["id"]}, token=token)
    assert code == 400, f"Expected 400 for product category cycle, got {code}"
    code, _ = req("DELETE", f"/api/product-categories/{custom_pcat['id']}", token=token)
    assert code == 200

    # Test satış ürününü sil (ham madde stokları zaten tam başlangıç değerinde)
    code, _ = req("DELETE", f"/api/products/{pid}", token=token)
    assert code == 200

    # 17. Web arayüzü HTML doğrulama
    code, html = req("GET", "/")
    assert code == 200 and "Harbor" in html and "Sabun Üretimi" in html and "Satış Ürünleri" in html and "product-modal" in html, f"Index page failed: {code}"

    print("TÜM UÇTAN UCA POSTGRESQL API TESTLERİ BAŞARIYLA GEÇTİ!")


if __name__ == "__main__":
    main()
