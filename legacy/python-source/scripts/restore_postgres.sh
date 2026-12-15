#!/usr/bin/env bash
set -euo pipefail

# Restore a database dump produced by scripts/backup_postgres.sh.
# Usage: ./scripts/restore_postgres.sh /path/to/dastyar-<timestamp>.sql.gz
#
# DESTRUCTIVE: this replaces the current contents of the target database
# with whatever is in the backup file. Stop the bot/api/worker processes
# first so nothing writes to the database mid-restore.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

if [ -z "${1:-}" ]; then
    echo "استفاده: $0 /path/to/backup.sql.gz" >&2
    exit 1
fi
BACKUP_FILE="$1"

if [ ! -f "$BACKUP_FILE" ]; then
    echo "فایل بکاپ پیدا نشد: $BACKUP_FILE" >&2
    exit 1
fi

if [ -z "${DATABASE_URL:-}" ] && [ -f "$REPO_ROOT/.env" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$REPO_ROOT/.env"
    set +a
fi

if [ -z "${DATABASE_URL:-}" ]; then
    echo "DATABASE_URL تنظیم نشده (نه در محیط، نه در .env)." >&2
    exit 1
fi

PG_URI="${DATABASE_URL/postgresql+asyncpg:/postgresql:}"

if [[ "$PG_URI" != postgresql://* ]]; then
    echo "DATABASE_URL روی PostgreSQL نیست ($DATABASE_URL) — این اسکریپت فقط برای Postgres است." >&2
    exit 1
fi

if ! command -v psql >/dev/null 2>&1; then
    echo "دستور psql پیدا نشد — پکیج postgresql-client را نصب کنید." >&2
    exit 1
fi

echo "هشدار: این کار محتوای فعلی دیتابیس مقصد را با محتوای بکاپ جایگزین می‌کند."
echo "قبل از ادامه، مطمئن شوید سرویس‌های bot/api/worker متوقف شده‌اند."
read -r -p "برای ادامه عبارت 'yes' را تایپ کنید: " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
    echo "لغو شد."
    exit 1
fi

gunzip -c "$BACKUP_FILE" | psql "$PG_URI"
echo "بازیابی با موفقیت انجام شد."
