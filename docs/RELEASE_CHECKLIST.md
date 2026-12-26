# چک‌لیست نهایی انتشار نسخهٔ تولید (Release Checklist)

این چک‌لیست آخرین گیت کنترل قبل از انتشار نسخهٔ نهایی **دستیار مدیر پلاس** روی هاست اشتراکی (cPanel) یا سرور VPS/Docker است.

## ۱. بررسی‌های خودکار (پیش از استقرار)
- [x] `npm run lint` بدون خطا (بررسی کامل TypeScript)
- [x] `npm run build` موفق (ساخت کلاینت با Vite و سرور با `tsc -p tsconfig.server.json`)
- [x] `npm test` شامل تست‌های واحد (`tests/platform.test.mjs`) و یکپارچگی HTTP (`tests/api.test.mjs`) با کد خروج `0`
- [x] `npx eslint firestore.rules` بدون خطا
- [x] فایل خط لوله CI در `.github/workflows/ci.yml` فعال است

## ۲. تنظیم متغیرهای محیطی روی سرور مقصد
- [ ] مقدار `SECRET_KEY` با یک رشته تصادفی قوی و منحصربه‌فرد تنظیم شود
- [ ] مقدار `STORAGE_DRIVER` تنظیم شود (`file` برای هاست ساده/دیسک ماندگار، یا پس از اتصال آداپتور نهایی پایگاه داده)
- [ ] در صورت فعال بودن ربات تلگرام: `TELEGRAM_BOT_TOKEN` و `TELEGRAM_WEBHOOK_PUBLIC_URL` (HTTPS عمومی) و `TELEGRAM_WEBHOOK_SECRET` ثبت شوند
- [ ] در صورت استفاده از درگاه پرداخت آبان‌گیت‌وی: `ABANGATEWAY_API_KEY` و `ABANGATEWAY_WEBHOOK_URL` تنظیم شوند
- [ ] مقدار `TRANSFER_ALLOW_PRIVATE_URLS=false` حفظ شود (مگر در شبکه داخلی مورد اعتماد)
- [ ] تنظیمات ایمیل/پروکسی و دسترسی ادمین Firebase (`ADMIN_EMAILS`) بررسی شوند

## ۳. استقرار با Docker یا هاست cPanel
- [ ] روی **VPS / Docker**: اجرای `docker compose up -d --build` و بررسی سلامت کانتینر
- [ ] روی **cPanel (Node.js App)**: آپلود بیلد `dist/` + `package.json` + تنظیم فایل استارت `dist/server/server.js` و `NODE_ENV=production`
- [ ] بررسی `GET /health/live` (پاسخ `200 ok`)
- [ ] بررسی `GET /health/ready` (پاسخ `200 ready` و `storage.ok: true`)
- [ ] بررسی سرآیندهای امنیتی در پاسخ (نبود `X-Powered-By` و وجود `X-Content-Type-Options: nosniff`)

## ۴. پشتیبان‌گیری و بازیابی
- [ ] گرفتن یک خروجی پشتیبان تمیز از پنل مدیریت و اطمینان از جایگزینی کلیدهای حساس با `[REDACTED]`
- [ ] ذخیره امن کلید رمزنگاری `SECRET_KEY` خارج از سرور (برای بازیابی توکن‌های رمزنگاری‌شده رله‌ها)
- [ ] آزمایش یک‌بارهٔ بازیابی بکاپ در محیط آزمایشی

## ۵. دو تصمیم باقی‌مانده مالک پروژه
1. **انتخاب و راه‌اندازی پایگاه داده نهایی روی هاست مقصد**: طرح آماده رابطه‌ای در `docs/sql/schema.sql` موجود است؛ پس از انتخاب PostgreSQL / MySQL / SQLite روی هاست، آداپتور مربوطه را در `src/core/storage/` اضافه و `STORAGE_DRIVER` را تغییر دهید.
2. **پاک‌سازی فایل‌ها و مهارت‌های قدیمی پایتون**: با دستور قبلی شما هیچ فایل قدیمی پایتون حذف نشد؛ هر زمان آماده بودید می‌توانید مجوز حذف آرشیو قدیمی را بدهید.
