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

    # 13. Web arayüzü HTML doğrulama
    code, html = req("GET", "/")
    assert code == 200 and "Müşteri CRM" in html, f"Index page failed: {code}"

    print("TÜM UÇTAN UCA POSTGRESQL API TESTLERİ BAŞARIYLA GEÇTİ!")


if __name__ == "__main__":
    main()
