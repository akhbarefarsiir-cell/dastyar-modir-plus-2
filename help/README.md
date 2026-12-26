# راهنماهای دستیار مدیر پلاس

این پوشه راهنماهای عملی و فارسی پروژه است. **نسخه فعلی نرم‌افزار با TypeScript / React / Node.js / Express ساخته شده است.**

## راهنماهای معماری ماژولار جدید (بخش اصلی و به‌روز)

- **[فهرست کامل راهنمای ماژول‌ها (`help/modules/`)](modules/README.md)**
  - [زیرساخت هسته و لایه ذخیره‌سازی قابل تعویض](modules/core-infrastructure.md)
  - [درگاه پرداخت آبان‌گیت‌وی](modules/payments.md)
  - [تأیید دومرحله‌ای (TOTP)](modules/security2fa.md)
  - [تیم و سطح دسترسی (RBAC)](modules/rbac.md)
  - [بکاپ امن و ربات گزارش](modules/backup.md)
  - [اعلان‌های روشن/خاموش سرور](modules/lifecycle.md)
  - [روبیکا، آیگپ، پراکسی و وبهوک](modules/messaging.md)
  - [ربات‌های انتقال داخلی و واتس‌اپ](modules/transfer-bots.md)
  - [ابزارهای محتوای اختصاصی و استوری](modules/content-tools.md)
  - [قابلیت حمل، هاست اشتراکی و تغییر دیتابیس](modules/portability-hosting.md)

## راهنماهای عمومی عملیات و استقرار

- **[متغیرهای `.env`](ENV_VARIABLES.md)** — فهرست متغیرهای محیطی (بدون مقدار محرمانه)
- **[اتصال سرور به GitHub](GITHUB_CONNECTION.md)** — دریافت کد از مخزن
- **[آپدیت خودکار](AUTO_DEPLOY.md)** — به‌روزرسانی کنترل‌شده سرور
- **[پنل مدیریت پلتفرم](PLATFORM_ADMIN.md)** — امکانات بخش مدیریت کل
- **[بکاپ و بازیابی](BACKUP_RESTORE.md)** — اصول نگهداری و بازیابی پشتیبان
- **[رفع اشکال رایج](TROUBLESHOOTING.md)** — بررسی خطاهای پرتکرار

## مستندات قدیمی‌تر (مربوط به نسخه پایتونی سابق — صرفاً آرشیو مرجع)

فایل‌های `INSTALLATION*.md`، `AUTO_BACKUP_REPORT_BOT.md`، `TRANSFER_BOTS.md` و `START_STOP_RESTART.md` برای نسخه پایتونی قبلی نوشته شده‌اند. برای نسخه فعلی از **README.md اصلی**، **`Dockerfile`**، **`docker-compose.yml`** و پوشه **`help/modules/`** استفاده کنید.
