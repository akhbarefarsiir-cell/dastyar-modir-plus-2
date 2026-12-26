# راهنمای ماژول درگاه پرداخت آبان‌گیت‌وی (`payments`)

- **مسیر کد سرور:** `src/modules/payments/`
- **مسیر کارت وب:** `src/client/modules/PaymentsCard.tsx`
- **محل در پنل:** **تنظیمات و اشتراک ← درگاه آبان‌گیت‌وی**
- **مسیر API:** `/api/modules/payments/*` و `/payments/abangateway/callback`

## امکانات
- ثبت سفارش قبل از انتقال کاربر به درگاه پرداخت.
- ارسال درخواست به آبان‌گیت‌وی با کلید سرور (`ABANGATEWAY_API_TOKEN`).
- تأیید (Verify) سمت سرور در Callback و جلوگیری از فعال‌سازی یا ثبت تکراری سفارش پرداخت‌شده.

## متغیرهای محیطی لازم
- `ABANGATEWAY_API_TOKEN`
- `ABANGATEWAY_BASE_URL` (پیش‌فرض: `https://abangateway.ir`)
- `ABANGATEWAY_PUBLIC_CALLBACK_URL`
