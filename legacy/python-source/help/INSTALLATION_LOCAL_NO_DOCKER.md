# نصب روی سیستم شخصی — بدون Docker

این راهنما برای کسی است که می‌خواهد ربات را روی کامپیوتر شخصی خودش (ویندوز یا لینوکس) اجرا کند **بدون نصب Docker** — یعنی خودِ Python، PostgreSQL و Redis مستقیم روی سیستم نصب می‌شوند. اگر ترجیح می‌دهید همه‌چیز داخل Docker باشد (نصب ساده‌تر، تمیزتر)، به‌جای این، [نصب روی سیستم شخصی — با Docker](INSTALLATION_LOCAL_DOCKER.md) را ببینید.

> این راهنما برای **تست/توسعه محلی** است، نه اجرای دائمی ۲۴ ساعته — با خاموش‌شدن کامپیوتر یا بستن پنجره‌ی ترمینال، ربات هم خاموش می‌شود. برای اجرای واقعی و همیشه‌روشن، به [نصب روی سرور — بدون Docker](INSTALLATION.md) یا [نصب روی سرور — با Docker](INSTALLATION_SERVER_DOCKER.md) بروید.

فرض این راهنما این است که هیچ‌کدام از این ابزارها را قبلاً نصب نکرده‌اید — همه‌چیز از صفر توضیح داده می‌شود.

## پیش‌نیاز

- توکن ربات از [@BotFather](https://t.me/BotFather) (در تلگرام به آن پیام بدهید، `/newbot` بزنید)
- آی‌دی عددی تلگرام خودتان از [@userinfobot](https://t.me/userinfobot)

---

## بخش الف — ویندوز

### ۱. نصب Python

از [python.org/downloads](https://www.python.org/downloads/) نسخه‌ی **3.12** را دانلود و نصب کنید. **حتماً** موقع نصب پایین صفحه‌ی اول تیک «Add python.exe to PATH» را بزنید — اگر این را رد کنید، همه‌ی دستورهای بعدی با خطای «python is not recognized» شکست می‌خورند و باید نصب را از اول انجام دهید.

بعد از نصب، یک پنجره‌ی جدید PowerShell باز کنید (کلیک راست روی دکمه‌ی استارت → Terminal) و تست کنید:
```powershell
python --version
```
باید چیزی مثل `Python 3.12.x` نشان دهد.

### ۲. نصب Git

از [git-scm.com/download/win](https://git-scm.com/download/win) دانلود و با تنظیمات پیش‌فرض نصب کنید.

### ۳. نصب PostgreSQL

از [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) آخرین نسخه را دانلود و نصب کنید. حین نصب:
- یک رمز برای کاربر `postgres` وارد می‌کنید — آن را جایی یادداشت کنید.
- پورت پیش‌فرض (`5432`) را تغییر ندهید.
- در آخر نصب، «Stack Builder» را باز نکنید (نیازی نیست، Cancel بزنید).

بعد از نصب، **SQL Shell (psql)** را از منوی استارت باز کنید (همه‌چیز را Enter بزنید تا رمزی که ساختید را بپرسد) و کاربر/دیتابیس پروژه را بسازید:
```sql
CREATE USER dastyar WITH PASSWORD 'یک-رمز-دلخواه';
CREATE DATABASE dastyar OWNER dastyar;
```
با `\q` خارج شوید.

### ۴. نصب Redis

Redis رسمی روی ویندوز پشتیبانی نمی‌شود. ساده‌ترین راه، نسخه‌ی ویندوزی **Memurai** (سازگار کامل با Redis) است:
1. از [memurai.com/get-memurai](https://www.memurai.com/get-memurai) نسخه‌ی رایگان (Developer) را دانلود و نصب کنید.
2. نصب‌کننده به‌صورت خودکار آن را به‌عنوان یک سرویس ویندوزی روشن می‌کند و روی پورت پیش‌فرض `6379` گوش می‌دهد — کار دیگری لازم نیست.

تست:
```powershell
memurai-cli ping
```
اگر `PONG` برگرداند، یعنی روشن است.

> اگر ترجیح می‌دهید به‌جای Memurai از WSL (لینوکس داخل ویندوز) استفاده کنید، بخش «لینوکس» همین راهنما را داخل WSL دنبال کنید — همان دستورهای `apt` کار می‌کنند.

### ۵. دریافت کد پروژه

```powershell
cd $HOME\Documents
git clone آدرس-مخزن-گیت‌هاب-شما dastyar-modir
cd dastyar-modir
```
(یا اگر یک فایل zip از کد دارید، آن را Extract کنید و وارد پوشه شوید.)

### ۶. محیط مجازی پایتون و نصب پکیج‌ها

```powershell
python -m venv venv
venv\Scripts\activate
pip install -r requirements-dev.txt
```
اگر دستور `activate` خطای «running scripts is disabled on this system» داد:
```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```
و دوباره `venv\Scripts\activate` را بزنید.

> نصب `Pillow` (کتابخانه‌ی پردازش تصویر) روی ویندوز معمولاً بدون مشکل است (نسخه‌ی از‌پیش‌کامپایل‌شده دارد)؛ اگر خطای کامپایل دیدید، مطمئن شوید نسخه‌ی پایتون دقیقاً ۳.۱۲ است (نه ۳.۱۳ یا بالاتر که ممکن است هنوز چرخ Pillow برایش منتشر نشده باشد).

### ۷. تنظیم `.env`

```powershell
copy .env.example .env
notepad .env
```
این مقدارها را دقیقاً همان چیزی بگذارید که در مرحله‌ی ۳ ساختید:
```
DATABASE_URL=postgresql+asyncpg://dastyar:رمزی_که_ساختید@localhost:5432/dastyar
REDIS_URL=redis://localhost:6379/0
TELEGRAM_BOT_TOKEN=توکن_واقعی_از_BotFather
BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID=آیدی_عددی_شما
SECRET_KEY=هر_رشته‌ی_تصادفی_طولانی
```
فایل را ذخیره و ببندید.

### ۸. اجرای Migration

```powershell
alembic upgrade head
```
اگر چند خط `Running upgrade ...` بدون خطا دیدید، دیتابیس آماده است.

### ۹. اجرا

سه پنجره‌ی PowerShell جدا باز کنید — در **هر کدام** اول باید `cd` به پوشه‌ی پروژه و `venv\Scripts\activate` بزنید:

**پنجره‌ی ۱ — ربات:**
```powershell
python -m dastyar.bot.main
```
**پنجره‌ی ۲ — Worker (زمان‌بندی/صف انتشار):**
```powershell
arq dastyar.workers.settings.WorkerSettings
```
**پنجره‌ی ۳ (اختیاری) — API:**
```powershell
uvicorn dastyar.api.main:app --reload
```

اگر پنجره‌ی ۱ بدون خطا بالا آمد، در تلگرام به ربات‌تان `/start` بزنید. برای توقف هرکدام، همان پنجره را انتخاب کنید و `Ctrl+C` بزنید.

با یکی از این سه اجرا (هرکدام اول اجرا شود)، اولین Super Admin به‌صورت خودکار با همان `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID` ساخته می‌شود — بعد در تلگرام `/admin` را بزنید.

---

## بخش ب — لینوکس دسکتاپ (اوبونتو/دبیان)

### ۱. پیش‌نیازهای سیستمی

```bash
sudo apt update
sudo apt install -y git python3-venv python3-pip libjpeg62-turbo-dev zlib1g-dev postgresql postgresql-contrib redis-server
```
```bash
sudo systemctl enable --now postgresql
sudo systemctl enable --now redis-server
```

### ۲. ساخت کاربر/دیتابیس Postgres

```bash
sudo -u postgres createuser dastyar -P
sudo -u postgres createdb dastyar -O dastyar
```
رمزی که وارد می‌کنید را یادداشت کنید — در `.env` لازم دارید.

### ۳. دریافت کد و محیط مجازی

```bash
cd ~
git clone آدرس-مخزن-گیت‌هاب-شما dastyar-modir
cd dastyar-modir
python3 -m venv venv
source venv/bin/activate
pip install -r requirements-dev.txt
```

### ۴. تنظیم `.env`

```bash
cp .env.example .env
nano .env
```
همان مقدارها را مثل بخش ویندوز پر کنید (با `DATABASE_URL`/`REDIS_URL` روی `localhost`).

### ۵. Migration و اجرا

```bash
alembic upgrade head
python3 -m dastyar.bot.main       # پنجره/ترمینال ۱
arq dastyar.workers.settings.WorkerSettings   # پنجره/ترمینال ۲
uvicorn dastyar.api.main:app --reload         # پنجره/ترمینال ۳ (اختیاری)
```

---

## باگ‌های رایج و راه‌حل‌شان

### `psycopg2`/`asyncpg` خطای اتصال می‌دهد: `password authentication failed`
رمزی که در `.env` نوشته‌اید با رمزی که هنگام `CREATE USER`/`createuser` ساختید یکی نیست. دوباره در `psql`/SQL Shell رمز کاربر `dastyar` را عوض کنید:
```sql
ALTER USER dastyar WITH PASSWORD 'رمز_جدید';
```
و همان رمز جدید را در `DATABASE_URL` بگذارید.

### `alembic upgrade head` می‌گوید `relation "..." already exists`
یعنی قبلاً یک‌بار روی همین دیتابیس migration اجرا کرده‌اید (یا دیتابیس را با ابزار دیگری ساخته‌اید که همان جدول‌ها را از قبل دارد). ساده‌ترین راه در محیط تست محلی، ساختن یک دیتابیس تازه است:
```sql
DROP DATABASE dastyar;
CREATE DATABASE dastyar OWNER dastyar;
```
و دوباره `alembic upgrade head`.

### Redis/Memurai بالا نمی‌آید یا `Connection refused`
- **ویندوز:** مطمئن شوید سرویس Memurai در حال اجراست — `services.msc` را باز کنید، دنبال «Memurai» بگردید، Status باید «Running» باشد.
- **لینوکس:** `sudo systemctl status redis-server` بزنید؛ اگر «Address already in use» دید، برنامه‌ی دیگری (مثلاً یک VPN) همان پورت را گرفته — پورت Redis را در `/etc/redis/redis.conf` عوض کنید و `REDIS_URL` را هم در `.env` هماهنگ کنید.

### `python is not recognized as an internal or external command`
یعنی موقع نصب پایتون تیک «Add python.exe to PATH» زده نشده. پایتون را Uninstall و دوباره نصب کنید، این‌بار حتماً آن تیک را بزنید.

### اتصال به تلگرام قطع می‌شود / `getaddrinfo failed`
یعنی `api.telegram.org` از شبکه‌ی شما فیلتر است — یا VPN روشن کنید، یا `TELEGRAM_PROXY_URL` را در `.env` به یک پروکسی http(s) واقعی تنظیم کنید. جزئیات کامل در [متغیرهای `.env`](ENV_VARIABLES.md) و [رفع اشکال رایج](TROUBLESHOOTING.md#vpn-dns).

### نصب `Pillow` یا `protobuf` با خطای کامپایل شکست می‌خورد
معمولاً یعنی نسخه‌ی پایتون شما با نسخه‌ای که آن پکیج از‌پیش‌کامپایل‌شده (wheel) دارد جور نیست. نسخه‌ی دقیق `python --version` را چک کنید — باید ۳.۱۲.x باشد، نه ۳.۹ و نه ۳.۱۳+.

## مرحله‌ی بعد

وقتی از عملکرد محلی مطمئن شدید، برای اجرای واقعی و دائمی به [نصب روی سرور — بدون Docker](INSTALLATION.md) یا [نصب روی سرور — با Docker](INSTALLATION_SERVER_DOCKER.md) بروید.
