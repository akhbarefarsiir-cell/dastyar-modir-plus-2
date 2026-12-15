# نصب روی سرور — با Docker

این راهنما دقیقاً همان مراحلی است که برای بالا آوردن ربات روی یک سرور Ubuntu واقعی، **با استفاده از Docker**، طی می‌شود — از سرور خالی تا ربات کاملاً دائمی و روشن. اگر ترجیح می‌دهید روی سرور بدون Docker (نصب مستقیم PostgreSQL/Redis/پایتون با systemd) اجرا کنید، به‌جای این، [نصب روی سرور — بدون Docker](INSTALLATION.md) را ببینید. برای تست روی کامپیوتر شخصی خودتان (نه سرور)، [نصب روی سیستم شخصی — با Docker](INSTALLATION_LOCAL_DOCKER.md) را ببینید.

**مزیت این روش نسبت به بدون-Docker:** نیازی به نصب دستی نسخه‌ی دقیق PostgreSQL/Redis/پایتون روی سرور نیست، و ساخت فایل‌های systemd هم لازم نیست — Docker خودش نگهبانی/ری‌استارت خودکار را انجام می‌دهد.

فرض این راهنما این است که هیچ‌چیز (نه حتی Docker) روی سرور از قبل نصب نیست.

## پیش‌نیاز

- یک سرور لینوکسی (Ubuntu 22.04 یا مشابه) با دسترسی SSH و یک کاربر با دسترسی `sudo`
- توکن ربات از [@BotFather](https://t.me/BotFather)
- آی‌دی عددی تلگرام خودتان از [@userinfobot](https://t.me/userinfobot)

## ۱. ساخت کاربر مخصوص ربات (اگر ندارید)

با کاربر `root` یا هر کاربری که `sudo` دارد:
```bash
adduser dastyar
usermod -aG sudo dastyar
```
> اگر موقع پر کردن اطلاعات (Full Name و…) خواستید رد شوید، به‌جای `Ctrl+C` فقط `Enter` بزنید.

از این‌جا به بعد با همین کاربر کار کنید:
```bash
su - dastyar
```

## ۲. نصب Docker

```bash
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker $USER
```
دستور آخر کاربر فعلی را عضو گروه `docker` می‌کند تا مجبور نباشید هر دستور Docker را با `sudo` بزنید. **این تغییر فقط بعد از خروج و ورود دوباره‌ی SSH اثر می‌کند** — یک‌بار از سرور خارج شوید (`exit` یا بستن اتصال) و دوباره SSH بزنید.

تست:
```bash
docker --version
docker compose version
```

Docker به‌صورت پیش‌فرض به‌عنوان یک سرویس systemd نصب می‌شود و با ری‌استارت سرور خودش دوباره بالا می‌آید — کار اضافه‌ای لازم نیست. تأیید:
```bash
sudo systemctl is-enabled docker
```
باید `enabled` نشان دهد.

## ۳. آوردن کد پروژه روی سرور

دو راه دارید:
- **روش توصیه‌شده:** کلون مستقیم از GitHub — به [اتصال سرور به GitHub](GITHUB_CONNECTION.md) مراجعه کنید (بعداً آپدیت‌ها هم خودکار می‌شوند).
- **روش ساده‌ی یک‌باره:**
  ```bash
  scp path\to\dastyar-modir.zip dastyar@IP_سرور:/home/dastyar/
  ```
  روی سرور:
  ```bash
  sudo apt update && sudo apt install -y unzip
  unzip dastyar-modir.zip -d dastyar-modir
  ```

## ۴. تنظیم `.env`

```bash
cd ~/dastyar-modir
cp .env.example .env
```
مقادیر زیر را با مقدار واقعی پر کنید (جزئیات کامل هر متغیر در [متغیرهای `.env`](ENV_VARIABLES.md)):
```bash
sed -i 's/^ENVIRONMENT=development/ENVIRONMENT=production/' .env
sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -hex 32)|" .env
sed -i 's|^TELEGRAM_BOT_TOKEN=.*|TELEGRAM_BOT_TOKEN=توکن_واقعی_ربات|' .env
sed -i 's|^BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID=.*|BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID=آیدی_عددی_تلگرام_شما|' .env
chmod 600 .env
```

**نکته‌ی حیاتی و رایج‌ترین باگ این روش:** مقدار پیش‌فرض `DATABASE_URL`/`REDIS_URL` در `.env.example` از `localhost` استفاده می‌کند. این برای اجرای *بدون* Docker درست است، اما این‌جا خودِ ربات هم داخل یک کانتینر اجرا می‌شود — از دید آن کانتینر، `localhost` یعنی «خودِ همان کانتینر»، نه کانتینر PostgreSQL/Redis کناری‌اش، و اتصال با `Connection refused` شکست می‌خورد. باید از نام سرویس در `docker-compose.yml` استفاده کنید:
```bash
sed -i 's|^DATABASE_URL=.*|DATABASE_URL=postgresql+asyncpg://dastyar:dastyar@postgres:5432/dastyar|' .env
sed -i 's|^REDIS_URL=.*|REDIS_URL=redis://redis:6379/0|' .env
```
(رمز `dastyar` همان چیزی است که `docker-compose.yml` برای سرویس `postgres` تعریف کرده — Docker خودش کاربر/دیتابیس را می‌سازد، نیازی به `createuser`/`createdb` دستی نیست.)

> اگر می‌خواهید رمز دیتابیس را عوض کنید، هم در `docker-compose.yml` (سرویس `postgres` → `POSTGRES_PASSWORD`) و هم در `DATABASE_URL` باید یکسان تغییرش دهید.

## ۵. بالا آوردن کل استک

```bash
docker compose up --build -d
```
اولین بار چند دقیقه طول می‌کشد (ساخت ایمیج + دانلود Postgres/Redis). بررسی:
```bash
docker compose ps
```
همه باید `running` باشند (Postgres/Redis باید `healthy` هم باشند).

## ۶. اجرای Migration

بالا‌آمدن کانتینرها به‌تنهایی جدول‌های دیتابیس را نمی‌سازد — این قدم را دستی بزنید:
```bash
docker compose run --rm api alembic upgrade head
```
اگر چند خط `Running upgrade ...` دیدید، دیتابیس آماده است. سرویس `bot` (که تا این لحظه احتمالاً به‌خاطر نبودن جدول‌ها در حال Restart-loop بوده) خودش را دوباره بالا می‌آورد — لازم نیست دستی لمسش کنید.

## ۷. بررسی نهایی

```bash
docker compose logs -f bot
```
باید «starting bot polling» را بدون خطای تکرارشونده ببینید. در تلگرام `/start` را امتحان کنید، بعد `Ctrl+C` (فقط نمایش لاگ را می‌بندد، کانتینر روشن می‌ماند).

اولین Super Admin با همان `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID` خودکار ساخته می‌شود — `/admin` را در تلگرام بزنید.

## دائمی‌بودن بعد از ری‌استارت سرور

نیازی به ساختن فایل systemd جداگانه نیست — همین که Docker خودش (مرحله‌ی ۲) با سرور بالا می‌آید، و هر سرویس در `docker-compose.yml` مقدار `restart: unless-stopped` دارد، یعنی با هر ری‌استارت سرور یا کرش کانتینر، Docker خودش همه را دوباره روشن می‌کند — کاری از دست شما لازم نیست.

## آپدیت کد بعداً

```bash
cd ~/dastyar-modir
git pull
docker compose up --build -d
docker compose run --rm api alembic upgrade head   # فقط اگر migration جدیدی اضافه شده
```
برای خودکارکردن همین سه خط با هر push، به [آپدیت خودکار](AUTO_DEPLOY.md) مراجعه کنید (آن راهنما برای اجرای بدون-Docker نوشته شده؛ برای این‌جا کافی‌ست در اسکریپتش به‌جای ری‌استارت سرویس‌های systemd، همین سه دستور بالا را بگذارید).

## باگ‌های رایج و راه‌حل‌شان

### سرویس `bot`/`worker`/`api` مدام Restart می‌شود
```bash
docker compose logs bot
```
دو علت رایج: مرحله‌ی ۶ (Migration) فراموش شده، یا `DATABASE_URL`/`REDIS_URL` هنوز `localhost` است (مرحله‌ی ۴).

### `permission denied while trying to connect to the Docker daemon socket`
یعنی هنوز از گروه `docker` (مرحله‌ی ۲) خارج/وارد نشده‌اید. یک‌بار کامل از SSH خارج شوید و دوباره وصل شوید. اگر باز هم بود:
```bash
newgrp docker
```

### پورت ۵۴۳۲ یا ۶۳۷۹ از قبل اشغال است
یعنی یک PostgreSQL/Redis دیگر (غیر از Docker) قبلاً مستقیم روی همین سرور نصب شده بود. یا آن سرویس‌های قدیمی را متوقف/حذف کنید:
```bash
sudo systemctl stop postgresql redis-server 2>/dev/null
sudo systemctl disable postgresql redis-server 2>/dev/null
```
یا در `docker-compose.yml` پورت سمت چپ (`"127.0.0.1:5432:5432"` → مثلاً `"127.0.0.1:5433:5432"`) را عوض کنید — این فقط پورت دسترسی از خودِ سرور را عوض می‌کند (دیتابیس عمداً از اینترنت در دسترس نیست)، ارتباط داخلی بین کانتینرها دست‌نخورده می‌ماند.

### فضای دیسک سرور پر می‌شود
```bash
docker system prune -f
```
ایمیج‌ها/کانتینرهای قدیمی بلااستفاده را پاک می‌کند، بدون لمس دیتای دیتابیس (که در یک volume جداست). **هرگز** `docker compose down -v` روی سرور تولیدی نزنید مگر عمداً بخواهید کل دیتابیس را پاک کنید — فلگ `-v` خودِ volume را هم حذف می‌کند.

### اتصال به تلگرام قطع می‌شود / `getaddrinfo failed`
معمولاً یعنی سرویس‌دهنده یا فایروال شبکه‌ی سرور اجازه‌ی اتصال به `api.telegram.org` را نمی‌دهد. `TELEGRAM_PROXY_URL` را در `.env` تنظیم کنید و دوباره `docker compose up -d` بزنید — جزئیات در [متغیرهای `.env`](ENV_VARIABLES.md).

### بعد از `docker compose run --rm api alembic upgrade head` هیچ خروجی‌ای نمی‌بینید یا معلق می‌ماند
اگر کانتینر `postgres` هنوز `healthy` نشده باشد (تازه بالا آمده)، این دستور منتظر می‌ماند. چند ثانیه صبر کنید یا اول `docker compose ps` بزنید تا مطمئن شوید `postgres` واقعاً `healthy` است.

## مرحله‌ی بعد

برای اینکه دیگر مجبور نباشید هر تغییر کد را دستی بیاورید، به [اتصال سرور به GitHub](GITHUB_CONNECTION.md) بروید. برای بکاپ خودکار دیتابیس، [بکاپ و بازیابی](BACKUP_RESTORE.md) را ببینید.
