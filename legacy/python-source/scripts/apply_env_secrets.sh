#!/usr/bin/env bash
set -euo pipefail

# Writes CI-managed secrets into the production .env, called from the
# "Deploy to server" GitHub Actions workflow over SSH right after
# deploy.sh — this is the "keep it in GitHub too" bootstrap/backup path
# for ABANGATEWAY_API_TOKEN; the everyday way to set or rotate it stays
# پنل ادمین → 💳 پرداخت‌ها → 🔑 تنظیم توکن AbanGateway (a GlobalSetting in
# the database, takes effect instantly, and always wins over this file —
# see `get_effective_abangateway_token`). Never touches anything this
# script doesn't explicitly know about.
#
# Idempotent: updates the line if it already exists, appends it if not,
# and is a complete no-op for any secret whose env var is empty/unset — so
# leaving the GitHub secret unset never wipes a value someone set by hand.
#
# Usage (matches what the workflow does): with ABANGATEWAY_API_TOKEN
# already exported, ENV_FILE=/home/dastyar/dastyar-modir/.env scripts/apply_env_secrets.sh
# (adjust ENV_FILE if your server's REPO_DIR — see help/AUTO_DEPLOY.md's
# deploy.sh — lives somewhere else).

ENV_FILE="${ENV_FILE:-/opt/dastyar-modir/.env}"

if [ ! -f "$ENV_FILE" ]; then
    echo "apply_env_secrets: $ENV_FILE پیدا نشد — رد شد." >&2
    exit 0
fi

CHANGED_FILE="$(mktemp)"
trap 'rm -f "$CHANGED_FILE"' EXIT

python3 - "$ENV_FILE" "$CHANGED_FILE" <<'PYEOF'
import os
import sys

env_file, changed_file = sys.argv[1], sys.argv[2]

# Add a new CI-managed secret here when one is introduced.
updates = {k: v for k, v in {"ABANGATEWAY_API_TOKEN": os.environ.get("ABANGATEWAY_API_TOKEN", "")}.items() if v}
if not updates:
    sys.exit(0)

with open(env_file) as f:
    lines = f.readlines()

seen, changed = set(), False
for i, line in enumerate(lines):
    stripped = line.strip()
    if "=" not in stripped or stripped.startswith("#"):
        continue
    key, _, current = stripped.partition("=")
    if key in updates:
        seen.add(key)
        if current != updates[key]:
            lines[i] = f"{key}={updates[key]}\n"
            changed = True

for key, value in updates.items():
    if key not in seen:
        lines.append(f"{key}={value}\n")
        changed = True

if changed:
    with open(env_file, "w") as f:
        f.writelines(lines)
    with open(changed_file, "w") as f:
        f.write("1")
PYEOF

if [ -s "$CHANGED_FILE" ]; then
    echo "apply_env_secrets: .env به‌روزرسانی شد — سرویس‌ها را ری‌استارت می‌کنم."
    # Best-effort, matching the NOPASSWD sudoers rule deploy.sh itself
    # relies on (help/AUTO_DEPLOY.md section 2: dastyar-bot + dastyar-worker
    # only) — must never fail the overall deploy if that rule or these unit
    # names don't exist on a given server; the next deploy.sh run (or the
    # bot's own next restart) picks up the .env change regardless.
    sudo systemctl restart dastyar-bot dastyar-worker 2>/dev/null || true
else
    echo "apply_env_secrets: تغییری لازم نبود."
fi
