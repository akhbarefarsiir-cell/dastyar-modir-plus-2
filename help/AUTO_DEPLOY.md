# آپدیت خودکار سرور

با این تنظیمات، هر وقت کد در GitHub تغییر کند، سرور شما **خودش** آخرین نسخه را می‌کشد، اگر لازم بود دیتابیس را آپدیت می‌کند، و ربات را ری‌استارت می‌کند — بدون هیچ کار دستی.

دو لایه با هم کار می‌کنند:
1. **GitHub Actions** — همان لحظه‌ی پوش، وصل می‌شود به سرور و آپدیت را انجام می‌دهد (سریع، ثانیه‌ای)
2. **یک Cron Job روی خود سرور** — هر ۵ دقیقه یک‌بار چک می‌کند، به‌عنوان پشتیبان اگر لایه‌ی اول به هر دلیلی کار نکرد

پیش‌نیاز: سرور باید از قبل [به GitHub وصل باشد](GITHUB_CONNECTION.md) (برای گرفتن کد).

## بخش ۱: اسکریپت آپدیت (`deploy.sh`)

این فایل قلب کل ماجراست — **خارج از پوشه‌ی پروژه** ذخیره می‌شود (چون خودش باید مستقل از کدی باشد که آپدیت می‌کند):

```bash
cat > ~/deploy.sh << 'EOF'
#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"

REPO_DIR="/home/dastyar/dastyar-modir"
BRANCH="claude/saas-multi-tenant-platform-ywoyhg"
LOG="/home/dastyar/deploy.log"

cd "$REPO_DIR"
git fetch origin "$BRANCH" >> "$LOG" 2>&1

LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse "origin/$BRANCH")

if [ "$LOCAL" == "$REMOTE" ]; then
    exit 0
fi

echo "$(date -u): updating $LOCAL -> $REMOTE" >> "$LOG"
git reset --hard "origin/$BRANCH" >> "$LOG" 2>&1
pip install --user -q -r requirements.txt >> "$LOG" 2>&1
alembic upgrade head >> "$LOG" 2>&1
sudo systemctl restart dastyar-bot dastyar-worker
echo "$(date -u): deploy finished" >> "$LOG"
EOF
chmod +x ~/deploy.sh
```

> **نکته‌ی مهم:** خط `export PATH="$HOME/.local/bin:$PATH"` ضروری است — چون `pip install --user` برنامه‌هایی مثل `alembic` را در `~/.local/bin` نصب می‌کند، ولی این مسیر در یک اتصال SSH غیرتعاملی (مثل چیزی که GitHub Actions استفاده می‌کند) به‌طور پیش‌فرض در PATH نیست. بدون این خط، آپدیت با خطای مبهم «Process exited with status 127» شکست می‌خورد (جزئیات در [رفع اشکال رایج](TROUBLESHOOTING.md#alembic-not-found)).

## بخش ۲: اجازه‌ی ری‌استارت بدون رمز

`deploy.sh` نیاز دارد بدون وارد کردن رمز، سرویس‌ها را ری‌استارت کند:

```bash
sudo tee /etc/sudoers.d/dastyar-deploy > /dev/null << 'EOF'
dastyar ALL=(root) NOPASSWD: /usr/bin/systemctl restart dastyar-bot dastyar-worker
EOF
sudo chmod 440 /etc/sudoers.d/dastyar-deploy
sudo visudo -c
```
باید `parsed OK` ببینید.

## بخش ۳: Cron Job (لایه‌ی پشتیبان، هر ۵ دقیقه)

```bash
(crontab -l 2>/dev/null; echo "*/5 * * * * /home/dastyar/deploy.sh") | crontab -
crontab -l
```

تست دستی:
```bash
~/deploy.sh
tail -5 ~/deploy.log
```

## بخش ۴: GitHub Actions (آپدیت فوری)

### ۴‌.۱ یک کلید SSH **جدا و جدید** بسازید

این کلید برعکس کلید بخش «اتصال به GitHub» است — این یکی به GitHub اجازه می‌دهد **وارد سرور شما** بشود:

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/gh_actions_deploy -N ""
cat ~/.ssh/gh_actions_deploy.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

کلید خصوصی را (برای مرحله‌ی بعد) به‌صورت یک خط base64 آماده کنید — این کار احتمال خراب‌شدن هنگام کپی-پیست چندخطی را از بین می‌برد:
```bash
base64 -w0 ~/.ssh/gh_actions_deploy
```
خروجی را (فقط همان رشته‌ی طولانی، بدون هیچ‌چیز اضافه‌ی قبل/بعدش) کپی کنید.

> ⚠️ خروجی `base64 -w0` خط جدید در انتها ندارد، پس ممکن است در ترمینال به prompt بعدی بچسبد — دقت کنید فقط خودِ رشته را کپی کنید، نه چیزی که بعدش چاپ می‌شود.

### ۴.۲ سه‌تا Secret در GitHub بسازید

در `github.com/<یوزرنیم>/<نام‌مخزن>/settings/secrets/actions`:

| Name | Value |
|---|---|
| `DEPLOY_SSH_KEY_B64` | خروجی `base64 -w0` بالا |
| `DEPLOY_HOST` | آی‌پی سرور |
| `DEPLOY_USER` | `dastyar` |

### ۴.۳ فایل workflow

این فایل از قبل در مسیر `.github/workflows/deploy.yml` پروژه هست (با هر `git pull` خودش می‌آید):

```yaml
name: Deploy to server

on:
  push:
    branches:
      - claude/saas-multi-tenant-platform-ywoyhg

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Decode the deploy key
        run: |
          echo "${{ secrets.DEPLOY_SSH_KEY_B64 }}" | base64 -d > "$RUNNER_TEMP/deploy_key"
          chmod 644 "$RUNNER_TEMP/deploy_key"
      - name: Run deploy.sh on the production server over SSH
        uses: appleboy/ssh-action@v1.0.3
        env:
          ABANGATEWAY_API_TOKEN: ${{ secrets.ABANGATEWAY_API_TOKEN }}
        with:
          host: ${{ secrets.DEPLOY_HOST }}
          username: ${{ secrets.DEPLOY_USER }}
          key_path: ${{ runner.temp }}/deploy_key
          envs: ABANGATEWAY_API_TOKEN
          script: |
            /home/dastyar/deploy.sh
            ENV_FILE=/home/dastyar/dastyar-modir/.env /home/dastyar/dastyar-modir/scripts/apply_env_secrets.sh || true
```

نکات ریز این فایل که به‌سختی پیدا شدند:
- کلید با `chmod 644` (نه `600`) ذخیره می‌شود، چون خودِ Action داخل یک Docker Container با کاربر دیگری اجرا می‌شود و با `600` نمی‌تواند فایل را بخواند. چون این فایل روی یک سرور موقت (Runner) است که بلافاصله بعد از اجرا نابود می‌شود، این کار خطر امنیتی واقعی ندارد.
- کلید به‌صورت base64 در Secret ذخیره می‌شود (نه متن مستقیم PEM چندخطی)، چون پیست چندخطی در برخی مرورگرها/ترمینال‌ها خراب می‌شود.
- خط آخر (`apply_env_secrets.sh`) اختیاری است — فقط وقتی چیزی انجام می‌دهد که Secret مربوطه (مثلاً `ABANGATEWAY_API_TOKEN`) واقعاً ساخته شده باشد؛ اگر نساخته باشیدش، این خط بی‌اثر است و به بقیه‌ی دیپلوی هم آسیبی نمی‌زند (`|| true`).

بعد از ساختن هر سه Secret، اولین پوش بعدی خودش این workflow را اجرا می‌کند. برای دیدن نتیجه: `github.com/<یوزرنیم>/<نام‌مخزن>/actions`.

## بخش ۵ (اختیاری): نگه‌داشتن توکن AbanGateway هم در GitHub

راه اصلی و سریع برای تنظیم/تعویض توکن AbanGateway همیشه پنل ادمین است (پنل ادمین → 💳 پرداخت‌ها → 🔑 تنظیم توکن AbanGateway) — همان لحظه فعال می‌شود، بدون نیاز به دیپلوی. این بخش فقط یک لایه‌ی پشتیبان/بکاپ اضافه است، برای وقتی می‌خواهید مقدار اولیه هم در تنظیمات ریپازیتوری گیت‌هاب (نه فقط در دیتابیس سرور) نگه داشته شود — مثلاً برای راه‌اندازی سریع یک سرور جدید.

در `github.com/<یوزرنیم>/<نام‌مخزن>/settings/secrets/actions` یک Secret دیگر اضافه کنید:

| Name | Value |
|---|---|
| `ABANGATEWAY_API_TOKEN` | توکن AbanGateway‌تان (مثلاً `ag_live_...`) |

با اولین پوش بعدی، این مقدار خودکار در `.env` سرور نوشته می‌شود (`scripts/apply_env_secrets.sh`، فراخوانی‌شده از همان workflow بالا). این اسکریپت idempotent است — اگر مقدار عوض نشده باشد کاری نمی‌کند، و اگر Secret را خالی بگذارید هرگز مقدار دستی/تنظیم‌شده از پنل را پاک نمی‌کند. اگر بعداً از پنل ادمین توکن دیگری تنظیم کنید، همان مقدار پنل ادمین همیشه اولویت دارد (چون در دیتابیس ذخیره می‌شود، نه در `.env`).

## چطور مطمئن شوم کار می‌کند؟

```bash
systemctl status dastyar-bot --no-pager -l
```
زمان «since» باید با آخرین آپدیت هم‌زمان باشد. لاگ آپدیت‌ها:
```bash
cat ~/deploy.log
```
