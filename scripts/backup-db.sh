#!/usr/bin/env bash
# Müşteri CRM — PostgreSQL Otomatik Yedekleme Betiği (Ubuntu cron uyumlu)
# Kullanım: ./scripts/backup-db.sh
# Cron örneği (her gece 03:00):
#   0 3 * * * /tam/yol/musteri-crm/scripts/backup-db.sh >> /var/log/musteri-crm-backup.log 2>&1

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_DIR}/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ -f "${PROJECT_DIR}/.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "${PROJECT_DIR}/.env"
  set +a
fi

DB_NAME="${POSTGRES_DB:-musteri_crm}"
DB_USER="${POSTGRES_USER:-crm_user}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/musteri_crm_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Yedekleme başlıyor: ${OUT_FILE}"
docker compose -f "${PROJECT_DIR}/docker-compose.yml" exec -T db \
  pg_dump -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists | gzip > "${OUT_FILE}"

# Eski yedekleri temizle
find "${BACKUP_DIR}" -type f -name "musteri_crm_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "[$(date -Iseconds)] Yedekleme tamamlandı: ${OUT_FILE}"
