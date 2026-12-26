# راهنماهای دستیار مدیر پلاس

این پوشه راهنماهای عملی و فارسی پروژه است. **نسخه فعلی نرم‌افزار به‌طور کامل با TypeScript / React / Node.js / Express پیاده‌سازی شده است.**

## راهنماهای استقرار و دیتابیس

- **[نصب روی هاست اشتراکی cPanel](../docs/CPANEL_DEPLOY.md)** — Setup Node.js App، `server.cjs`، `.env`، دامنه/SSL و phpMyAdmin
- **[نصب روی سرور / Docker](../docs/DEPLOYMENT.md)** — Docker Compose و اجرای تولیدی Node.js 22
- **[چک‌لیست نهایی انتشار](../docs/RELEASE_CHECKLIST.md)** — گیت‌های کنترل پیش از باز کردن سرویس
- **[طرح دیتابیس MySQL/MariaDB ویژه cPanel](../docs/sql/schema.mysql.sql)** و **[PostgreSQL](../docs/sql/schema.sql)**

## راهنماهای معماری ماژولار (`help/modules/`)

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

## راهنماهای عمومی عملیات

- **[متغیرهای `.env`](ENV_VARIABLES.md)** — فهرست متغیرهای محیطی (بدون مقدار محرمانه)
- **[اتصال سرور به GitHub](GITHUB_CONNECTION.md)** — دریافت کد از مخزن
- **[آپدیت خودکار](AUTO_DEPLOY.md)** — به‌روزرسانی کنترل‌شده سرور
- **[پنل مدیریت پلتفرم](PLATFORM_ADMIN.md)** — امکانات بخش مدیریت کل
- **[بکاپ و بازیابی](BACKUP_RESTORE.md)** — اصول نگهداری و بازیابی پشتیبان
- **[رفع اشکال رایج](TROUBLESHOOTING.md)** — بررسی خطاهای پرتکرار
