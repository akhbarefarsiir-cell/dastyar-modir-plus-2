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
- [ ] در صورت فعال بودن ربات تلگرام: `TELEGRAM_BOT_TOKEN`، `TELEGRAM_WEBHOOK_PUBLIC_URL=https://dastyar.farsi-group.ir/bot/webhook` و `TELEGRAM_WEBHOOK_SECRET` ثبت شوند
- [ ] در صورت استفاده از درگاه پرداخت آبان‌گیت‌وی: `ABANGATEWAY_API_TOKEN` و `ABANGATEWAY_PUBLIC_CALLBACK_URL=https://dastyar.farsi-group.ir/payments/abangateway/callback` تنظیم شوند
- [ ] دامنه `dastyar.farsi-group.ir` در **Firebase Authentication → Settings → Authorized domains** ثبت شود
- [ ] مقدار `TRANSFER_ALLOW_PRIVATE_URLS=false` حفظ شود (مگر در شبکه داخلی مورد اعتماد)
- [ ] تنظیمات ایمیل/پروکسی و دسترسی ادمین Firebase (`ADMIN_EMAILS`) بررسی شوند

## ۳. استقرار روی هاست اشتراکی cPanel (یا VPS/Docker)
- [ ] روی **cPanel (Setup Node.js App)**: طبق **`docs/CPANEL_DEPLOY.md`** فایل‌های `dist/`، `package.json`، `server.cjs` و `.env` را خارج از `public_html` آپلود کرده و فایل استارت را روی `server.cjs` قرار دهید
- [ ] *(اختیاری برای MySQL روی cPanel)*: فایل **`docs/sql/schema.mysql.sql`** را از طریق phpMyAdmin در دیتابیس MySQL/MariaDB وارد کنید
- [ ] روی **VPS / Docker**: اجرای `docker compose up -d --build` و بررسی سلامت کانتینر
- [ ] بررسی `GET /health/live` (پاسخ `200 ok`)
- [ ] بررسی `GET /health/ready` (پاسخ `200 ready` و `storage.ok: true`)
- [ ] بررسی سرآیندهای امنیتی در پاسخ (نبود `X-Powered-By` و وجود `X-Content-Type-Options: nosniff`)

## ۴. پشتیبان‌گیری و بازیابی
- [ ] گرفتن یک خروجی پشتیبان تمیز از پنل مدیریت و اطمینان از جایگزینی کلیدهای حساس با `[REDACTED]`
- [ ] ذخیره امن کلید رمزنگاری `SECRET_KEY` خارج از سرور (برای بازیابی توکن‌های رمزنگاری‌شده رله‌ها)
- [ ] آزمایش یک‌بارهٔ بازیابی بکاپ در محیط آزمایشی

## ۵. وضعیت پاک‌سازی و تنها اطلاعات لازم از طرف شما
- [x] **حذف کامل فایل‌ها و مهارت‌های قدیمی پایتون**: انجام شد؛ ساختار مخزن اکنون صددرصد روی TypeScript یکدست است.
- [x] **تنظیم دامنه نهایی در راهنمای استقرار و چک‌لیست**: `https://dastyar.farsi-group.ir` در `docs/CPANEL_DEPLOY.md` و این چک‌لیست ثبت شد.
- [ ] **ثبت کلیدهای واقعی روی هاست cPanel**: مقدارهای محرمانه (`.env`) را مستقیماً روی سرور قرار دهید و در صورت نیاز به MySQL، `docs/sql/schema.mysql.sql` را در phpMyAdmin ایمپورت کنید.
