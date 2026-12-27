# راهنمای نصب روی هاست اشتراکی cPanel (TypeScript / Node.js)

این راهنما مخصوص راه‌اندازی **دستیار مدیر پلاس** روی هاست اشتراکی دارای **cPanel** و قابلیت **Setup Node.js App** است.

> **دامنه نهایی تنظیم‌شده:** `https://dastyar.farsi-group.ir`

---

## ۱. پیش‌نیازهای هاست cPanel
- بخش **Setup Node.js App** با نسخه **Node.js `18.20.8` یا بالاتر**. زنجیره ساخت پروژه به Vite 6 و Tailwind CSS 3 منتقل شده تا هم با Node 18.20.8 و هم با Node 22+ سازگار باشد. برای هاست شما که Node 18.20.8 دارد، همین نسخه قابل استفاده است؛ در صورت فراهم شدن Node 22 یا بالاتر، ارتقا توصیه می‌شود.
- **هشدار امنیتی:** Node.js 18 از 30 آوریل 2025 به پایان عمر پشتیبانی رسمی رسیده و دیگر وصله امنیتی رسمی دریافت نمی‌کند. سازگاری فنی به معنی توصیه امنیتی برای استفاده بلندمدت نیست.
- گواهی SSL فعال (**AutoSSL / Let's Encrypt**) برای دامنه `https://dastyar.farsi-group.ir`
- دسترسی به **File Manager** یا SSH/Git
- *(اختیاری برای دیتابیس رابطه‌ای)*: **MySQL 8+** یا **MariaDB 10.6+** در cPanel

---

## ۲. ساخت نسخه نهایی (Build)
روی سیستم خودتان (یا اگر SSH دارید داخل سرور) این دستورات را اجرا کنید:

```bash
npm install
npm run lint
npm run build
```

خروجی تولیدی در پوشه `dist/` ساخته می‌شود و در گیت‌هاب نیز نگهداری می‌شود تا روی هاست اشتراکی cPanel بدون نیاز به بیلد مجدد مستقیم در دسترس باشد:
- `dist/client/` ← فایل‌های استاتیک رابط کاربری React/Vite
- `dist/server/` ← کد سرور TypeScript کامپایل‌شده به JavaScript

---

## ۳. آپلود فایل‌ها در cPanel
یک پوشه خارج از `public_html` بسازید (مثلاً `/home/<USER>/dastyar-modir-plus`) و این موارد را داخل آن قرار دهید:
- `dist/`
- `package.json`
- `package-lock.json` *(در صورت وجود)*
- `server.cjs` *(نقطه شروع سازگار با Passenger در cPanel)*
- `firebase-applet-config.json` *(برای تأیید توکن ورود Firebase در سمت سرور)*
- `.env` *(از روی `.env.example` بسازید)*
- `data/` *(پوشه خالی با دسترسی نوشتن برای کاربر هاست جهت ذخیره فایل‌ها و توکن‌های رمزنگاری‌شده)*

> **مهم:** فایل `.env` و پوشه `data/` را هرگز داخل `public_html` قرار ندهید و روی پوشه `data/` دسترسی `700` و روی `.env` دسترسی `600` بگذارید.

---

## ۴. تنظیم اپلیکیشن در **Setup Node.js App**
در cPanel وارد **Setup Node.js App** شوید و **Create Application** را بزنید:

| فیلد | مقدار پیشنهادی |
|---|---|
| **Node.js version** | `18.20.8` (برای هاست فعلی) یا `22.x` و بالاتر در صورت ارائه هاست |
| **Application mode** | `Production` |
| **Application root** | `dastyar-modir-plus` |
| **Application URL** | `dastyar.farsi-group.ir` |
| **Application startup file** | `server.cjs` |

پس از ساخت اپلیکیشن:
1. دکمه **Run NPM Install** را بزنید (یا در ترمینال محیط مجازی، `npm install --omit=dev` را اجرا کنید).
2. اپلیکیشن را **Restart** کنید.

---

## ۵. تنظیم متغیرهای محیطی (`.env`)
در فایل `/home/<USER>/dastyar-modir-plus/.env` مقادیر واقعی را ثبت کنید:

```env
NODE_ENV=production
ENVIRONMENT=production
HOST=0.0.0.0
STORAGE_DRIVER=file
SECRET_KEY=<یک رشته تصادفی قوی ۶۴ کاراکتری>
TRANSFER_ALLOW_PRIVATE_URLS=false

# تنظیمات ربات تلگرام (در صورت استفاده)
TELEGRAM_BOT_TOKEN=<BOT_TOKEN>
TELEGRAM_WEBHOOK_PUBLIC_URL=https://dastyar.farsi-group.ir/bot/webhook
TELEGRAM_WEBHOOK_SECRET=<یک رشته تصادفی قوی>

# درگاه پرداخت آبان‌گیت‌وی (در صورت استفاده)
ABANGATEWAY_API_TOKEN=<API_TOKEN>
ABANGATEWAY_PUBLIC_CALLBACK_URL=https://dastyar.farsi-group.ir/payments/abangateway/callback
```

---

## ۶. دیتابیس روی هاست اشتراکی (دو انتخاب)
1. **سریع‌ترین حالت بدون نیاز به تنظیم اضافی (`STORAGE_DRIVER=file`)**:
   - تمام تنظیمات ماژول‌ها، محدودیت نرخ‌ها و لاگ‌ها به‌صورت اتمیک در `data/platform-store.json` و توکن‌های رله به‌صورت رمزنگاری‌شده (`AES-256-GCM`) ذخیره می‌شوند.
   - برای شروع روی cPanel بلافاصله آماده است.
2. **آماده‌سازی دیتابیس MySQL / MariaDB در cPanel**:
   - در بخش **MySQL Databases** یک دیتابیس و کاربر بسازید و **ALL PRIVILEGES** بدهید.
   - در **phpMyAdmin** همان دیتابیس را انتخاب کرده و فایل **`docs/sql/schema.mysql.sql`** را Import کنید.
   - سپس اطلاعات دیتابیس را در آداپتور جدید `src/core/storage/` متصل کنید و مقدار `STORAGE_DRIVER` را روی نام درایور جدید قرار دهید؛ بقیه بخش‌های برنامه بدون هیچ تغییری کار می‌کنند.

---

## ۷. بررسی سلامت و اتصال نهایی
پس از Restart اپلیکیشن، این دو نشانی را در مرورگر باز کنید:
- `https://dastyar.farsi-group.ir/health/live` ← باید `{"status":"ok",...}` برگرداند.
- `https://dastyar.farsi-group.ir/health/ready` ← باید `{"status":"ready","storage":{"ok":true,...},...}` برگرداند.

سپس پیش از استفاده از ورود گوگل، دامنه `dastyar.farsi-group.ir` را در پنل Firebase بخش **Authentication → Settings → Authorized domains** اضافه کنید.

از تب **اتصال ربات** در پنل مدیریت:
- چون دامنه `https://dastyar.farsi-group.ir` دارای HTTPS عمومی است، **Webhook** را فعال کنید (توصیه‌شده برای هاست اشتراکی).
- از تنظیم **Cron Job** در cPanel برای ارسال درخواست سلامت دوره‌ای به `https://dastyar.farsi-group.ir/health/live` (اختیاری) یا پشتیبان‌گیری منظم از پوشه `data/` استفاده کنید.
