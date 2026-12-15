#!/usr/bin/env bash
set -euo pipefail

# Automated Postgres backup for دستیار مدیر (Phase 10: Backup/Deployment).
# Dumps the whole database with pg_dump, gzips it into a timestamped file,
# and deletes anything older than the retention window — meant to run on
# a cron job or systemd timer on the production server (see
# docs/DEPLOYMENT.md), not by hand.
#
# Env vars (all optional except DATABASE_URL, which is read from the
# environment or from .env in the repo root if not already set):
#   BACKUP_DIR             where dumps are written (default: ./backups)
#   BACKUP_RETENTION_DAYS  delete dumps older than this many days (default: 30,
#                          matches GlobalSetting.backup_retention_days)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

if [ -z "${DATABASE_URL:-}" ] && [ -f "$REPO_ROOT/.env" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$REPO_ROOT/.env"
    set +a
fi

if [ -z "${DATABASE_URL:-}" ]; then
    echo "DATABASE_URL تنظیم نشده (نه در محیط، نه در .env) — بکاپ ممکن نیست." >&2
    exit 1
fi

# pg_dump wants a plain postgresql:// URI; SQLAlchemy's async driver
# suffix (+asyncpg) isn't a scheme pg_dump understands.
PG_URI="${DATABASE_URL/postgresql+asyncpg:/postgresql:}"

if [[ "$PG_URI" != postgresql://* ]]; then
    echo "DATABASE_URL روی PostgreSQL نیست ($DATABASE_URL) — این اسکریپت فقط برای Postgres است (نه SQLite)." >&2
    exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
    echo "دستور pg_dump پیدا نشد — پکیج postgresql-client را نصب کنید (مثلاً apt install postgresql-client)." >&2
    exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$BACKUP_DIR/dastyar-${TIMESTAMP}.sql.gz"

echo "در حال گرفتن بکاپ از دیتابیس..."
pg_dump "$PG_URI" | gzip > "${OUT_FILE}.tmp"
mv "${OUT_FILE}.tmp" "$OUT_FILE"
echo "بکاپ ذخیره شد: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"

echo "حذف بکاپ‌های قدیمی‌تر از ${RETENTION_DAYS} روز..."
find "$BACKUP_DIR" -name 'dastyar-*.sql.gz' -type f -mtime "+${RETENTION_DAYS}" -print -delete

echo "تمام شد."
