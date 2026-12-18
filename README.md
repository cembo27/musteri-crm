# Harbor — Ubuntu + PostgreSQL Müşteri Yönetim Sistemi

Ubuntu üzerinde çalışan, tüm verileri **PostgreSQL 16** veritabanında saklayan ve telefon, tablet veya başka bilgisayarlardan tarayıcıyla erişilebilen modern **Harbor** Müşteri Yönetim Sistemi (CRM).

## Özellikler

- **PostgreSQL 16 Veritabanı:** İlişkisel müşteri tabloları + istediğiniz kadar ekstra alan ekleyebileceğiniz **`JSONB` özel alanlar** + **`pg_trgm`** hızlı Türkçe arama indeksi.
- **Responsive Web Arayüzü:** Masaüstünde tablo görünümü, telefon/tablette otomatik kart görünümü; tek tıkla arama (`tel:`), WhatsApp ve e-posta kısayolları.
- **Müşteri Yönetimi:** Ekleme, düzenleme, renkli etiketleme, şehir/durum/etiket filtreleme, arama, arşivleme (soft delete) ve geri yükleme.
- **Görüşme Notları & Hatırlatmalar:** Telefon, toplantı, e-posta ve görev notları; tarihli hatırlatmalar ve gecikmiş hatırlatma uyarıları.
- **CSV İçe / Dışa Aktarma:** Excel uyumlu UTF-8 BOM CSV indirme ve mevcut müşteri listelerini toplu yükleme (fazla sütunlar otomatik özel alanlara aktarılır).
- **Güvenli Çoklu Kullanıcı Erişimi:** `bcrypt` şifre koruması, `HttpOnly` JWT oturumu, Admin / Personel rolleri.

---

## Ubuntu'da Hızlı Kurulum (Docker ile)

1. Ubuntu'da Docker ve Compose kurulu değilse kurun:
   ```bash
   sudo apt-get update
   sudo apt-get install -y docker.io docker-compose-v2
   sudo usermod -aG docker $USER
   # Grup değişikliği için oturumu kapatıp tekrar açın
   ```

2. Kurulum betiğini çalıştırın:
   ```bash
   chmod +x scripts/install-ubuntu.sh scripts/backup-db.sh
   ./scripts/install-ubuntu.sh
   ```

3. `.env` dosyasındaki ilk giriş bilgilerini (`ADMIN_EMAIL` ve `ADMIN_PASSWORD`) istediğiniz gibi düzenleyip uygulamayı yeniden başlatabilirsiniz:
   ```bash
   nano .env
   docker compose up -d
   ```

---

## Başka Cihazlardan ve Web'den Erişim

### Seçenek 1: Aynı Ev / Ofis Ağı (LAN)
Ubuntu makinenizin yerel IP adresini öğrenin:
```bash
hostname -I
```
Ubuntu güvenlik duvarı (UFW) açıksa 8000 portuna izin verin:
```bash
sudo ufw allow 8000/tcp
```
Aynı Wi-Fi / ağdaki telefon, tablet veya bilgisayardan tarayıcıya şunu yazın:
```text
http://<UBUNTU_IP>:8000
```

### Seçenek 2: Dışarıdan Her Yerden Güvenli Erişim — Tailscale VPN (Önerilen)
Port açmadan veya alan adı almadan telefonunuzdan/laptopunuzdan her yerden güvenle bağlanmak için:
1. Ubuntu'ya Tailscale kurun:
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```
2. Telefonunuza ve diğer cihazlarınıza Tailscale uygulamasını kurup aynı hesapla giriş yapın.
3. Ubuntu'nun Tailscale IP'si üzerinden her yerden erişin: `http://100.x.y.z:8000`

### Seçenek 3: Alan Adı + Otomatik HTTPS (Herkese Açık Web Yayını)
Bir alan adınız (ör. `crm.alanadiniz.com`) varsa ve A kaydını Ubuntu sunucunuzun IP adresine yönlendirdiyseniz:
1. `.env` dosyasında şu iki satırı güncelleyin:
   ```env
   APP_DOMAIN=crm.alanadiniz.com
   COOKIE_SECURE=true
   ```
2. UFW ile 80 ve 443 portlarını açın:
   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   ```
3. Caddy HTTPS servisiyle başlatın (Let's Encrypt SSL sertifikası otomatik alınır ve yenilenir):
   ```bash
   docker compose --profile https up -d
   ```

*(Alternatif olarak modemde port açmadan kendi domain'inizle yayınlamak için Cloudflare Tunnel (`cloudflared`) kurup `http://localhost:8000` adresine yönlendirebilirsiniz.)*

---

## Otomatik PostgreSQL Yedekleme

Tek seferlik yedek almak için:
```bash
./scripts/backup-db.sh
```
Her gece 03:00'te otomatik yedek almak için `crontab -e` içine ekleyin (son 30 günün yedeğini saklar):
```cron
0 3 * * * /tam/yol/musteri-crm/scripts/backup-db.sh >> /var/log/musteri-crm-backup.log 2>&1
```

Yedekten geri yüklemek için:
```bash
gunzip -c backups/musteri_crm_TARIH.sql.gz | docker compose exec -T db psql -U crm_user -d musteri_crm
```
