# راهنمای اجرای نسخه تولید (Production) — دستیار مدیر پلاس (TypeScript / Node.js)

نسخه فعال این پلتفرم به‌صورت کامل با **TypeScript · React 19 · Vite · Node.js 22 · Express** پیاده‌سازی شده است.

## مسیرهای استقرار

1. **هاست اشتراکی cPanel (توصیه‌شده برای استقرار سریع روی دامنه):**
   راهنمای کامل گام‌به‌گام را در **[docs/CPANEL_DEPLOY.md](CPANEL_DEPLOY.md)** ببینید.
   - نقطه شروع سازگار با Passenger: `server.cjs`
   - طرح دیتابیس MySQL/MariaDB ویژه phpMyAdmin: `docs/sql/schema.mysql.sql`

2. **سرور VPS با Docker Compose:**
   ```bash
   cp .env.example .env
   # مقادیر واقعی را در .env وارد کنید
   docker compose up -d --build
   ```

3. **اجرای مستقیم Node.js 22 روی سرور لینوکس:**
   ```bash
   npm ci
   npm run lint
   npm run build
   NODE_ENV=production node dist/server/server.js
   ```

## طرح‌های آماده پایگاه داده
- **MySQL 8+ / MariaDB 10.6+ (cPanel):** `docs/sql/schema.mysql.sql`
- **PostgreSQL 15+ (سرور اختصاصی / Docker):** `docs/sql/schema.sql`

## بررسی سلامت سرویس
- `GET /health/live` ← زنده بودن فرایند Node.js
- `GET /health/ready` ← سلامت لایه ذخیره‌سازی و ماژول‌های ثبت‌شده

## چک‌لیست امنیتی پیش از انتشار
- مقدار `SECRET_KEY` یک رشته تصادفی و منحصربه‌فرد باشد و نسخه پشتیبان امن آن خارج از سرور نگهداری شود.
- دسترسی فایل `.env` برابر `600` و پوشه `data/` برابر `700` باشد.
- مقدار `TRANSFER_ALLOW_PRIVATE_URLS=false` حفظ شود.
- فایل‌های کامل چک‌لیست در **[docs/RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)** موجود است.
