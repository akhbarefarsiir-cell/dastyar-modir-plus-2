# راهنمای قابلیت حمل، هاست اشتراکی و تغییر دیتابیس

این نرم‌افزار طوری طراحی شده که **به هیچ ابزار یا سرویس ابری قفل نشود** و بتوانید آن را روی هاست‌های اشتراکی Node.js (مثل cPanel)، سرور مجازی (VPS) یا Docker اجرا کنید.

## ۱. تغییر محل ذخیره‌سازی بدون دستکاری ماژول‌ها

همه ماژول‌های جدید فقط از `src/core/persistence.ts` استفاده می‌کنند که پشت قرارداد `KeyValueStoreAdapter` (`src/core/storage/types.ts`) قرار دارد:

| مقدار `STORAGE_DRIVER` | نحوه ذخیره داده | مناسب برای |
|---|---|---|
| `file` *(پیش‌فرض)* | فایل JSON اتمیک در `data/platform-store.json` | هاست اشتراکی cPanel و VPS سبک (بدون نیاز به نصب دیتابیس) |
| `memory` | حافظه موقت RAM | تست‌های خودکار و CI |

### چطور به PostgreSQL / MySQL / SQLite مهاجرت کنیم؟
۱. یک فایل جدید مثل `src/core/storage/sqlAdapter.ts` بسازید که فقط متدهای `get`، `set`، `delete`، `listNamespaces`، `exportAll`، `flushSync` و `healthCheck` را پیاده‌سازی کند.
۲. در `src/core/storage/index.ts` یک شرط `if (driver === "sql")` اضافه کنید.
۳. مقدار `STORAGE_DRIVER=sql` و `DATABASE_URL=...` را در `.env` بگذارید.
۴. **هیچ تغییری در `payments`، `rbac`، `backup`، `security2fa`، `messaging`، `transferBots` یا `contentTools` لازم نیست.**

## ۲. اجرا روی هاست اشتراکی cPanel (بخش Setup Node.js App)
- **Node.js Version:** نسخه 20 یا 22
- **Startup File:** `dist/server/server.js`
- **Build Command:** `npm install && npm run build`
- **متغیرهای محیطی:** `NODE_ENV=production`، `PORT=3000`، `STORAGE_DRIVER=file`، `DATA_DIR=data`، `SECRET_KEY=<مقدار تصادفی>`
- **نکته مهم هاست ایران:** اگر سرور در داخل ایران باشد، برای اتصال به سرورهای تلگرام به پروکسی یا متغیر `TELEGRAM_API_BASE_URL` نیاز دارید.
- **نکته واترمارک ویدیو:** اگر روی هاست اشتراکی `ffmpeg` نصب نباشد، انتشار متن، تصاویر و کارت‌های استوری SVG بدون مشکل کار می‌کنند.

## ۳. بررسی وضعیت بعد از استقرار
- `GET /health/live` ← باید HTTP 200 برگرداند.
- `GET /health/ready` ← وضعیت واقعی آداپتور ذخیره‌سازی و ماژول‌ها را برمی‌گرداند.
