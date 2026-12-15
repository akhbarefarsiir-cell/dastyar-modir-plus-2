# راهنمای اجرای واقعی (Production) روی سرور لینوکسی

این سند مکمل `README.md` (اجرای محلی/توسعه) است — همان مراحل، ولی با تنظیمات و احتیاط‌های لازم برای اجرای واقعی و مداوم روی یک سرور.

## ۱. پیش‌نیازهای سرور

- یک VPS/سرور لینوکسی (Ubuntu 22.04+ یا Debian 12+ توصیه می‌شود) با حداقل ۱ vCPU / ۲GB RAM
- دسترسی SSH با کاربر غیر-root که به `sudo` دسترسی دارد
- یکی از این دو مسیر:
  - **Docker + Docker Compose** (ساده‌ترین راه — این ریپو از قبل `docker-compose.yml` کامل دارد)
  - یا نصب مستقیم: Python 3.12، PostgreSQL 16+، Redis 7+، Git

> نکته مهم: چون ربات به‌صورت پیش‌فرض با **Polling** کار می‌کند (نه Webhook)، سرور نیازی به IP عمومی باز/دامنه/SSL ندارد — فقط باید بتواند خودش به `api.telegram.org` وصل شود. اگر بعداً خواستید به Webhook سوییچ کنید، بخش ۷ را ببینید.

## ۲. دریافت کد و تنظیم `.env`

```bash
git clone <آدرس‌ریپو> /opt/dastyar-modir
cd /opt/dastyar-modir
cp .env.example .env
```

مقادیر زیر را در `.env` **حتماً** برای Production تغییر دهید:

| متغیر | مقدار برای Production |
|---|---|
| `ENVIRONMENT` | `production` — از این نسخه به بعد، اجرا با SQLite یا بدون Redis واقعی **عمداً با خطا متوقف می‌شود** (بخش ۳) |
| `SECRET_KEY` | یک رشته تصادفی و طولانی جدید — با `openssl rand -hex 32` بسازید؛ هرگز مقدار پیش‌فرض `.env.example` را نگه ندارید |
| `DATABASE_URL` | آدرس واقعی PostgreSQL (بخش ۴) |
| `REDIS_URL` | آدرس واقعی Redis (بخش ۴) |
| `TELEGRAM_BOT_TOKEN` | توکن واقعی ربات از BotFather |
| `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID` | آی‌دی عددی تلگرام اولین مدیر پلتفرم |
| `TELEGRAM_WEBHOOK_SECRET` | فقط اگر از Webhook استفاده می‌کنید — یک رشته تصادفی جدید |

دسترسی فایل `.env` را محدود کنید تا فقط کاربر سرویس بتواند آن را بخواند:

```bash
chmod 600 .env
```

## ۳. چرا نمی‌توان همان تنظیمات تست را روی سرور بالا آورد

نسخه‌ی فعلی این محافظت‌ها را به‌صورت کد اجرا می‌کند، نه فقط توصیه‌ی مستند:

- اگر `ENVIRONMENT=production` باشد ولی `DATABASE_URL` روی SQLite مانده باشد، فرآیند (bot/api/worker) با یک پیام فارسی روشن **اصلاً بالا نمی‌آید**.
- اگر `ENVIRONMENT=production` باشد ولی Redis در دسترس نباشد، ربات دیگر به‌صورت خاموش به حافظه‌ی داخلی (in-memory) سوییچ نمی‌کند — با خطا متوقف می‌شود.

دلیل: SQLite تک‌نویسنده است و حافظه‌ی داخلی FSM با ری‌استارت یا با بیش از یک پردازش (Bot + Worker + API) از بین می‌رود/به‌اشتراک گذاشته نمی‌شود — قابل قبول برای تست روی یک لپ‌تاپ، نه برای یک سرویس واقعی.

## ۴. راه‌اندازی PostgreSQL و Redis

### گزینه‌ی الف — Docker Compose (توصیه‌شده، ساده‌ترین)

```bash
docker compose up -d postgres redis
```

`DATABASE_URL`/`REDIS_URL` پیش‌فرض در `.env.example` دقیقاً با این سرویس‌ها هماهنگ است (`localhost:5432` و `localhost:6379`).

### گزینه‌ی ب — نصب مستقیم روی سرور

```bash
sudo apt update && sudo apt install -y postgresql postgresql-contrib redis-server
sudo -u postgres createuser dastyar -P     # رمز عبور را وارد کنید
sudo -u postgres createdb dastyar -O dastyar
```

سپس در `.env`:

```
DATABASE_URL=postgresql+asyncpg://dastyar:<رمز>@localhost:5432/dastyar
REDIS_URL=redis://localhost:6379/0
```

در هر دو حالت، Postgres/Redis را طوری تنظیم کنید که فقط از `localhost` قابل دسترسی باشند (پیش‌فرض هر دو همین‌طور است) — هرگز پورت ۵۴۳۲/۶۳۷۹ را مستقیم به اینترنت باز نکنید.

## ۵. اجرای Migration

```bash
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
```

(اگر با Docker Compose بالا می‌آورید، این مرحله داخل کانتینر `bot`/`api` هم در startup اجرا می‌شود — نیازی به تکرار دستی نیست، ولی اجرای مستقیم `alembic upgrade head` بعد از هر بروزرسانی کد safest است.)

## ۶. بالا آوردن سرویس‌ها

### گزینه‌ی الف — Docker Compose

```bash
docker compose up -d --build
```

سه سرویس `bot`، `worker`، `api` هرکدام به‌صورت جدا بالا می‌آیند و در صورت crash با `restart: unless-stopped` (در `docker-compose.yml` از قبل تنظیم شده) خودشان دوباره اجرا می‌شوند.

### گزینه‌ی ب — systemd (اجرای مستقیم بدون Docker)

سه Unit جدا برای Bot / Worker / API بسازید — مثال برای Bot (`/etc/systemd/system/dastyar-bot.service`):

```ini
[Unit]
Description=Dastyar Modir - Telegram Bot
After=network.target postgresql.service redis-server.service

[Service]
Type=simple
User=dastyar
WorkingDirectory=/opt/dastyar-modir
EnvironmentFile=/opt/dastyar-modir/.env
ExecStart=/opt/dastyar-modir/venv/bin/python -m dastyar.bot.main
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

همین الگو را برای Worker و API هم بسازید (فقط `ExecStart` عوض می‌شود):

```
# /etc/systemd/system/dastyar-worker.service
ExecStart=/opt/dastyar-modir/venv/bin/arq dastyar.workers.settings.WorkerSettings

# /etc/systemd/system/dastyar-api.service
ExecStart=/opt/dastyar-modir/venv/bin/uvicorn dastyar.api.main:app --host 127.0.0.1 --port 8000
```

فعال‌سازی:

```bash
sudo useradd -r -s /usr/sbin/nologin dastyar    # اگر کاربر سرویس هنوز نساخته‌اید
sudo chown -R dastyar:dastyar /opt/dastyar-modir
sudo systemctl daemon-reload
sudo systemctl enable --now dastyar-bot dastyar-worker dastyar-api
sudo systemctl status dastyar-bot
```

مشاهده‌ی لاگ زنده: `journalctl -u dastyar-bot -f`

> **نکته درباره‌ی `dastyar-worker`:** این سرویس صف انتشار (`publishing`) را پردازش می‌کند — یعنی همان چیزی که پیام‌های ارسالی به کانال‌ها را واقعاً می‌فرستد. اتصال یک کانال به روبیکا (بخش «🔄 اتصال به پیام‌رسان‌های داخلی» در تنظیمات هر کانال) یک صف یا سرویس جداگانه نمی‌خواهد و از همین صف انتشار عبور می‌کند.

## ۷. Polling در برابر Webhook

- **Polling (پیش‌فرض، توصیه‌شده برای شروع)** — همان `python -m dastyar.bot.main`؛ نیازی به دامنه/SSL/پورت باز ندارد، برای اکثر بارها کافی است.
- **Webhook** (`dastyar/api/bot_api.py`، مسیر `/bot/webhook`) — برای بار بسیار بالا یا وقتی سرویس API را پشت یک دامنه‌ی HTTPS واقعی (مثلاً با Nginx + Let's Encrypt) قرار داده‌اید. برای فعال‌سازی:
  1. سرویس API را پشت Nginx با گواهی SSL معتبر (`certbot --nginx`) بیاورید.
  2. `TELEGRAM_WEBHOOK_PUBLIC_URL` و `TELEGRAM_WEBHOOK_SECRET` را در `.env` تنظیم کنید.
  3. یک‌بار `setWebhook` تلگرام را با این آدرس و `secret_token` صدا بزنید.
  4. سرویس `dastyar-bot` (Polling) را متوقف کنید — همزمان Polling و Webhook نباید فعال باشند.

برای اکثر استفاده‌ها Polling کاملاً کافی است؛ این مسیر را فقط در صورت نیاز واقعی دنبال کنید.

## ۸. بکاپ خودکار و بازیابی

`scripts/backup_postgres.sh` کل دیتابیس را با `pg_dump` می‌گیرد، gzip می‌کند، و بکاپ‌های قدیمی‌تر از `BACKUP_RETENTION_DAYS` (پیش‌فرض ۳۰ روز — هماهنگ با `GlobalSetting.backup_retention_days`) را پاک می‌کند.

اجرای دستی:

```bash
BACKUP_DIR=/var/backups/dastyar BACKUP_RETENTION_DAYS=30 ./scripts/backup_postgres.sh
```

### زمان‌بندی خودکار — با cron

```bash
sudo crontab -u dastyar -e
```

و این خط را اضافه کنید (هر شب ساعت ۳ بامداد):

```
0 3 * * * BACKUP_DIR=/var/backups/dastyar BACKUP_RETENTION_DAYS=30 /opt/dastyar-modir/scripts/backup_postgres.sh >> /var/log/dastyar-backup.log 2>&1
```

### زمان‌بندی خودکار — با systemd timer (جایگزین cron)

`/etc/systemd/system/dastyar-backup.service`:

```ini
[Unit]
Description=Dastyar Modir - Postgres Backup

[Service]
Type=oneshot
User=dastyar
WorkingDirectory=/opt/dastyar-modir
Environment=BACKUP_DIR=/var/backups/dastyar
Environment=BACKUP_RETENTION_DAYS=30
ExecStart=/opt/dastyar-modir/scripts/backup_postgres.sh
```

`/etc/systemd/system/dastyar-backup.timer`:

```ini
[Unit]
Description=Run Dastyar backup nightly

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dastyar-backup.timer
```

### بازیابی

```bash
# سرویس‌ها را متوقف کنید تا هم‌زمان چیزی روی دیتابیس ننویسد
sudo systemctl stop dastyar-bot dastyar-worker dastyar-api   # یا docker compose stop bot worker api

./scripts/restore_postgres.sh /var/backups/dastyar/dastyar-<timestamp>.sql.gz

sudo systemctl start dastyar-bot dastyar-worker dastyar-api
```

**توصیه:** هر چند ماه یک‌بار، یک بازیابی آزمایشی روی یک دیتابیس تست انجام دهید — بکاپی که هرگز بازیابی‌اش تست نشده، تضمینی نیست.

## ۹. بروزرسانی (Deploy نسخه‌ی جدید)

```bash
cd /opt/dastyar-modir
git pull origin claude/saas-multi-tenant-platform-ywoyhg
source venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
sudo systemctl restart dastyar-bot dastyar-worker dastyar-api
```

(یا با Docker: `git pull && docker compose up -d --build`)

توصیه: قبل از هر بروزرسانی روی سرور، `./scripts/backup_postgres.sh` را دستی اجرا کنید.

## ۱۰. چک‌لیست امنیتی قبل از باز کردن ربات به کاربران واقعی

- [ ] `SECRET_KEY` یک مقدار تصادفی واقعی است، نه مقدار نمونه‌ی `.env.example`
- [ ] `.env` روی سرور `chmod 600` است و هرگز به هیچ Git ریپازیتوری Commit نشده
- [ ] `DATABASE_URL`/`REDIS_URL` فقط از `localhost` قابل دسترسی‌اند (پورت‌های ۵۴۳۲/۶۳۷۹ به اینترنت باز نیستند)
- [ ] فایروال سرور (`ufw`/`iptables`) فقط پورت SSH (و در صورت استفاده از Webhook، پورت ۴۴۳) را باز نگه می‌دارد
- [ ] 2FA برای همه‌ی Platform Adminها فعال است (پنل مدیریت پلتفرم ← 🔐 امنیت دو مرحله‌ای)
- [ ] محدودیت‌های ضد اسپم (`rate_limit_defaults`) بررسی و در صورت نیاز از پنل تنظیم شده
- [ ] بکاپ خودکار (بخش ۸) فعال است و حداقل یک‌بار بازیابی‌اش تست شده
- [ ] لاگ سرویس‌ها (`journalctl -u dastyar-bot -f` یا `docker compose logs -f`) پاک است و خطای مکرر ندارد
- [ ] سیستم‌عامل و پکیج‌های سرور (`apt upgrade`) به‌روزند

## ۱۱. مشاهده‌ی سلامت سیستم

از داخل ربات، `/admin` ← «📊 Dashboard» و «🛠 Monitoring» وضعیت زنده‌ی دیتابیس، Redis، صف‌های در انتظار، و خطاهای اخیر را نشان می‌دهند — این اولین جایی است که بعد از هر Deploy باید چک کنید.
