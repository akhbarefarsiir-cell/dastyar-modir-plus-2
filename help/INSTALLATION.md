# نصب و راه‌اندازی روی سرور لینوکسی — بدون Docker

این راهنما دقیقاً همان مراحلی است که برای بالا آوردن ربات روی یک سرور Ubuntu واقعی، **بدون Docker** (نصب مستقیم PostgreSQL/Redis/پایتون + systemd)، طی می‌شود — از سرور خالی تا ربات کاملاً دائمی و روشن. اگر ترجیح می‌دهید همه‌چیز داخل Docker باشد (نصب ساده‌تر، بدون ساختن فایل‌های systemd دستی)، به‌جای این، [نصب روی سرور — با Docker](INSTALLATION_SERVER_DOCKER.md) را ببینید. برای تست محلی روی کامپیوتر شخصی (نه سرور)، [نصب روی سیستم شخصی — بدون Docker](INSTALLATION_LOCAL_NO_DOCKER.md) یا [نصب روی سیستم شخصی — با Docker](INSTALLATION_LOCAL_DOCKER.md) را ببینید.

## پیش‌نیاز

- یک سرور لینوکسی (Ubuntu 22.04 یا مشابه) با دسترسی SSH و یک کاربر با دسترسی `sudo`
- توکن ربات از BotFather
- آی‌دی عددی تلگرام خودتان (از `@userinfobot` بگیرید)

## ۱. ساخت کاربر مخصوص ربات (اگر ندارید)

با کاربر `root` یا هر کاربری که `sudo` دارد:

```bash
adduser dastyar
usermod -aG sudo dastyar
```

> اگر موقع پر کردن اطلاعات (Full Name، Room Number و...) خواستید رد شوید، به‌جای `Ctrl+C` فقط `Enter` بزنید — قطع‌کردن با `Ctrl+C` ممکن است پردازش ساخت کاربر را ناقص بگذارد (هرچند خود حساب معمولاً سالم می‌ماند).

## ۲. نصب پیش‌نیازهای سیستم

```bash
sudo apt update
sudo apt install -y git unzip python3-pip python3-venv libjpeg62-turbo-dev zlib1g-dev postgresql postgresql-contrib redis-server
```

بعد از نصب، هر دو سرویس را روشن و همیشه‌فعال کنید:

```bash
sudo systemctl enable --now postgresql
sudo systemctl enable --now redis-server
```

اگر Redis روی پورت پیش‌فرض (۶۳۷۹) بالا نیامد و خطای «Address already in use» داد، یعنی برنامه‌ی دیگری (مثلاً یک پنل VPN مثل Hiddify) از قبل روی همان پورت هست — ببینید [رفع اشکال رایج](TROUBLESHOOTING.md#redis-port-conflict).

## ۳. آوردن کد پروژه روی سرور

دو راه دارید:
- **روش توصیه‌شده:** کلون مستقیم از GitHub — به [اتصال سرور به GitHub](GITHUB_CONNECTION.md) مراجعه کنید (بعداً آپدیت‌ها هم خودکار می‌شوند).
- **روش ساده‌ی یک‌باره:** یک فایل zip از کد را از Claude بگیرید و به سرور آپلود کنید:
  ```bash
  scp path\to\dastyar-modir.zip dastyar@IP_سرور:/home/dastyar/
  ```
  بعد روی سرور:
  ```bash
  su - dastyar
  unzip dastyar-modir.zip -d dastyar-modir
  ```

مسیر نهایی باید دقیقاً `/home/dastyar/dastyar-modir` باشد (این مسیر در فایل‌های systemd که پایین‌تر می‌سازیم فرض شده).

## ۴. ساخت دیتابیس Postgres

```bash
sudo -u postgres createuser dastyar -P
```
یک رمز وارد کنید (دو بار) — همین رمز را در `.env` لازم دارید.

```bash
sudo -u postgres createdb dastyar -O dastyar
```

تست اتصال:
```bash
psql -h localhost -U dastyar -d dastyar -c "SELECT 1;"
```

## ۵. نصب پکیج‌های پایتون

```bash
cd ~/dastyar-modir
pip install --user -r requirements.txt
```

> این پروژه از `pip install --user` استفاده می‌کند (نه `venv`) چون معمولاً روی این نوع سرورها نسخه‌ی دقیق پایتون مورد نیاز (۳.۱۲) از قبل نصب نیست و نصبش با `venv` دردسر اضافه دارد؛ `pip install --user` با پایتون سیستم (۳.۱۰ یا بالاتر) هم به‌خوبی کار می‌کند. برنامه‌های نصب‌شده در `~/.local/bin` قرار می‌گیرند — این نکته در بخش [رفع اشکال رایج](TROUBLESHOOTING.md#alembic-not-found) اهمیت پیدا می‌کند.

## ۶. تنظیم `.env`

```bash
cp .env.example .env
```

مقادیر زیر را حتماً با مقدار واقعی پر کنید (جزئیات کامل هر متغیر در [متغیرهای `.env`](ENV_VARIABLES.md)):

```bash
sed -i 's/^ENVIRONMENT=development/ENVIRONMENT=production/' .env
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -hex 32)|" .env
sed -i 's|^DATABASE_URL=.*|DATABASE_URL=postgresql+asyncpg://dastyar:رمز_دیتابیس@localhost:5432/dastyar|' .env
sed -i 's|^TELEGRAM_BOT_TOKEN=.*|TELEGRAM_BOT_TOKEN=توکن_واقعی_ربات|' .env
sed -i 's|^BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID=.*|BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID=آیدی_عددی_تلگرام_شما|' .env
chmod 600 .env
```

(اگر Redis روی پورت غیر پیش‌فرض تنظیم شده، `REDIS_URL` را هم اصلاح کنید — مثال در [رفع اشکال رایج](TROUBLESHOOTING.md#redis-port-conflict).)

## ۷. اجرای Migration

```bash
alembic upgrade head
```

اگر بدون خطا چند خط `Running upgrade ...` دیدید، دیتابیس آماده است.

## ۸. یک تست دستی سریع

```bash
python3 -m dastyar.bot.main
```
(`python` روی خیلی از سرورها وجود ندارد، حتماً `python3` بزنید.) اگر بدون خطا بالا آمد، `/start` را در تلگرام امتحان کنید، بعد `Ctrl+C`.

## ۹. اجرای دائمی با systemd

```bash
sudo tee /etc/systemd/system/dastyar-bot.service > /dev/null << 'EOF'
[Unit]
Description=Dastyar Modir - Bot
After=network.target postgresql.service redis-server.service

[Service]
Type=simple
User=dastyar
WorkingDirectory=/home/dastyar/dastyar-modir
EnvironmentFile=/home/dastyar/dastyar-modir/.env
ExecStart=/usr/bin/python3 -m dastyar.bot.main
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/dastyar-worker.service > /dev/null << 'EOF'
[Unit]
Description=Dastyar Modir - Worker
After=network.target postgresql.service redis-server.service

[Service]
Type=simple
User=dastyar
WorkingDirectory=/home/dastyar/dastyar-modir
EnvironmentFile=/home/dastyar/dastyar-modir/.env
ExecStart=/home/dastyar/.local/bin/arq dastyar.workers.settings.WorkerSettings
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now dastyar-bot dastyar-worker
```

> `dastyar-worker` صف انتشار (`publishing`) را پردازش می‌کند — همان چیزی که پیام‌ها را واقعاً به کانال‌ها می‌فرستد. اتصال یک کانال به روبیکا از همین سرویس و همین صف استفاده می‌کند؛ سرویس یا صف جداگانه‌ای لازم نیست.

بررسی:
```bash
systemctl status dastyar-bot --no-pager -l
```
باید `active (running)` سبز ببینید. حالا حتی با بستن SSH یا ری‌استارت سرور، ربات خودش دوباره بالا می‌آید (چون `enable` زده شده).

لاگ زنده در صورت مشکل:
```bash
journalctl -u dastyar-bot -f
```

## مرحله‌ی بعد

برای اینکه دیگر مجبور نباشید هر تغییر کد را دستی زیپ/آپلود کنید، به [اتصال سرور به GitHub](GITHUB_CONNECTION.md) و [آپدیت خودکار](AUTO_DEPLOY.md) بروید.
