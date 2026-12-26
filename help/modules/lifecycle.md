# راهنمای ماژول اعلان روشن/خاموش سرور (`lifecycle`)

- **مسیر کد سرور:** `src/modules/lifecycle/lifecycle.service.ts`

## عملکرد
هنگام روشن‌شدن (`startup`)، ری‌استارت (`restart`) یا خاموشی (`shutdown`) سرور، پیامی حاوی زمان و وضعیت سلامت تمام ماژول‌های ثبت‌شده به شناسه تلگرام سوپرادمین ارسال می‌شود.

## متغیرهای محیطی لازم
- `BACKUP_BOT_TOKEN` یا `TELEGRAM_BOT_TOKEN`
- `BOOTSTRAP_SUPER_ADMIN_TELEGRAM_ID`
