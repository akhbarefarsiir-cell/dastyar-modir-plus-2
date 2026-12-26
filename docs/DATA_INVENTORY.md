# نقشه یکپارچه منابع داده (Data Inventory & Single Source of Truth)

این سند تمام نقاط ذخیره‌سازی داده در پلتفرم **دستیار مدیر پلاس** را مشخص می‌کند تا قبل از هر مهاجرت به هاست اشتراکی (cPanel) یا سرور اختصاصی (PostgreSQL / MySQL / SQLite)، مالکیت و ماندگاری هر داده شفاف باشد.

---

## ۱. کلکسیون‌های Firebase Firestore (سمت کلاینت / مدیریت حساب و فضای کاری)

منبع: `src/client/firestoreService.ts`

| مسیر Firestore | محتوا | مالک / محدودیت دسترسی |
|---|---|---|
| `users/{uid}` | پروفایل کاربر، نقش و وضعیت اشتراک | کاربر مالک / ادمین |
| `workspaces/{workspaceId}` | اطلاعات فضای کاری | اعضای مجاز و `ownerUid` |
| `workspaces/{workspaceId}/channels/{channelId}` | کانال‌های ثبت‌شده در فضای کاری | مالک فضای کاری |
| `workspaces/{workspaceId}/posts/{postId}` | پست‌ها، پیش‌نویس‌ها و وضعیت انتشار | مالک فضای کاری |
| `platform/config` | تنظیمات عمومی پلتفرم | ادمین پلتفرم (نوشتن) |
| `platform/adminMeta` | فراداده مدیریت پلتفرم | ادمین پلتفرم |
| `platformScreens/{id}` | پیکربندی صفحه‌های پلتفرم | ادمین پلتفرم |
| `forceSubChannels/{id}` | کانال‌های عضویت اجباری | ادمین پلتفرم |
| `plans/{id}` | پلن‌های اشتراک | ادمین پلتفرم |
| `subscriptionRequests/{id}` | درخواست‌های خرید/ارتقای اشتراک | کاربر ایجادکننده / ادمین |

---

## ۲. Namespaceهای ذخیره‌شده در `data/platform-store.json` (آداپتور قابل تعویض)

منبع: `src/core/persistence.ts` و `src/core/storage/` (`STORAGE_DRIVER=file|memory`)

| Namespace | ماژول مالک | نوع داده | نکات امنیتی |
|---|---|---|---|
| `payments_orders` | `src/modules/payments/abangateway.service.ts` | سفارش‌های پرداخت AbanGateway | بررسی عدم پرداخت تکراری (`PAID`) |
| `security_2fa` | `src/modules/security2fa/totp.service.ts` | تنظیمات 2FA، کلید TOTP و هش کدهای بازیابی | کلید با AES-256-GCM رمزنگاری و کدها SHA-256 هش می‌شوند |
| `workspace_rbac_members` | `src/modules/rbac/rbac.service.ts` | اعضای تیم فضای کاری و نقش‌ها | جداسازی بر اساس `ownerUid` و `workspaceId` |
| `backup_notifier` | `src/modules/backup/backup.service.ts` | تنظیمات پشتیبان‌گیری و وضعیت آخرین ارسال | خروجی بکاپ با `exportSanitizedSnapshot` پاک‌سازی می‌شود |
| `messaging_bridge_configs` | `src/modules/messaging/messaging.service.ts` | تنظیمات پل‌های Rubika و iGap و مسیر مخفی وب‌هوک | اعتبارسنجی آدرس و پروکسی قبل از ارسال |
| `transfer_bot_pairings` | `src/modules/transferBots/transferBots.service.ts` | کدهای اتصال یک‌بارمصرف ربات‌های انتقال | ذخیره فقط به‌صورت هش SHA-256 با انقضای ۱۵ دقیقه |
| `rate_limits_studio_send` | `src/core/rateLimit.ts` (فراخوانی از `src/routes/studio.ts`) | شمارنده‌های زمانی ارسال هر کاربر | مقاوم در برابر ری‌استارت سرور؛ قابل تعویض با Redis |
| `rate_limits_payments_callback` | `src/core/rateLimit.ts` (فراخوانی از `src/routes/payments.ts`) | شمارنده محدودسازی درخواست بازگشت درگاه پرداخت | جلوگیری از ارسال سیل‌آسای درخواست تکراری |
| `core_audit_logs` | `src/store.ts` | آخرین ۵۰۰ رخداد ثبت‌شده حسابرسی | ماندگار در آداپتور فعال و بازیابی خودکار هنگام راه‌اندازی |

---

## ۳. فایل‌های JSON اختصاصی ربات (Runtime)

منبع: `src/telegramRuntime.ts`

| مسیر فایل | محتوا | وضعیت امنیتی |
|---|---|---|
| `data/bot-runtime.json` | وضعیت اجرای ربات، کانال‌ها و نشست‌ها | محلی روی سرور (در `.gitignore`) |
| `data/relay-secrets.json` | توکن‌ها و آدرس رله پیام‌رسان‌های داخلی | **توکن‌ها با `AES-256-GCM` (`enc:v1:`) رمزنگاری می‌شوند** |
| `data/social-secrets.json` | توکن‌ها و آدرس رله شبکه‌های اجتماعی | **توکن‌ها با `AES-256-GCM` (`enc:v1:`) رمزنگاری می‌شوند** |
| `data/scheduled-jobs.json` | صف کارهای زمان‌بندی‌شده ربات | نوشتن اتمی با فایل موقت و `rename` |

---

## ۴. داده‌های موقت در حافظه (`src/store.ts`)

| ساختار | نقش | یادداشت مهاجرت |
|---|---|---|
| `db` و `redis` در `src/store.ts` | کش و وضعیت موقت سطح API | نباید به‌عنوان منبع نهایی داده در تولید چندپروسه‌ای استفاده شوند |

---

## ۵. پشتیبان‌گیری و مخفی‌سازی اطلاعات حساس

- تابع `exportSanitizedSnapshot()` در `src/core/persistence.ts` به‌صورت بازگشتی تمام کلیدهای منطبق با الگوی:
  `token | secret | password | passcode | apikey | api_key | authorization | privatekey | private_key | totp | recovery | credential | proxy`
  را به `[REDACTED]` یا `[EMPTY]` تبدیل می‌کند.
- فایل‌های `data/*.json` و `*.tmp` در `.gitignore` ثبت شده‌اند تا هیچ‌گاه وارد مخزن گیت نشوند.

---

## ۶. مسیر مهاجرت به پایگاه داده هاست (PostgreSQL / MySQL / SQLite)

1. اجرای اسکریپت `docs/sql/schema.sql` روی پایگاه داده مقصد (PostgreSQL آماده است و با حداقل تغییر روی MySQL / SQLite نیز قابل استفاده است).
2. پیاده‌سازی یک کلاس مطابق قرارداد `KeyValueStoreAdapter` در `src/core/storage/` (مثلاً `postgresAdapter.ts` یا `mysqlAdapter.ts`).
3. ثبت آن در `src/core/storage/index.ts` با مقدار جدید `STORAGE_DRIVER`.
4. انتقال داده از `data/platform-store.json` به جدول ساده `platform_kv (namespace PRIMARY KEY, value_json, updated_at)`.
5. استفاده از `importVerifiedSnapshot()` در `src/core/persistence.ts` برای اعتبارسنجی و جلوگیری از بازنویسی با مقادیر مخفی‌شده (`[REDACTED]`).
6. بدون نیاز به تغییر در کدهای `src/modules/` یا `src/core/rateLimit.ts`.
