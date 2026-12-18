#!/usr/bin/env bash
# Ubuntu üzerinde Müşteri CRM hızlı kurulum yardımcısı
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${PROJECT_DIR}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker bulunamadı. Kurmak için Ubuntu'da şu komutları çalıştırabilirsiniz:"
  echo "  sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2"
  echo "  sudo usermod -aG docker \$USER"
  exit 1
fi

if [[ ! -f .env ]]; then
  cp .env.example .env
  RAND_SECRET="$(openssl rand -hex 32 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(32))')"
  RAND_DB_PW="$(openssl rand -hex 16 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(16))')"
  sed -i "s|degistirilmesi_gereken_uzun_rastgele_gizli_anahtar_en_az_32_karakter|${RAND_SECRET}|g" .env
  sed -i "s|guclu_veritabani_sifresi_degistirin|${RAND_DB_PW}|g" .env
  echo ".env dosyası güvenli rastgele anahtarlarla oluşturuldu."
  echo "Lütfen .env içindeki ADMIN_EMAIL ve ADMIN_PASSWORD değerlerini kontrol edin."
fi

echo "Container'lar derlenip başlatılıyor..."
docker compose up -d --build

LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
APP_PORT="$(grep -E '^APP_PORT=' .env | cut -d= -f2 || echo 8000)"
APP_PORT="${APP_PORT:-8000}"

echo ""
echo "Kurulum tamamlandı!"
echo "  Yerel erişim     : http://localhost:${APP_PORT}"
if [[ -n "${LOCAL_IP}" ]]; then
  echo "  Aynı ağdan (LAN) : http://${LOCAL_IP}:${APP_PORT}"
fi
echo ""
echo "Alan adı ile HTTPS açmak için .env dosyasında APP_DOMAIN ve COOKIE_SECURE=true ayarlayıp:"
echo "  docker compose --profile https up -d"
