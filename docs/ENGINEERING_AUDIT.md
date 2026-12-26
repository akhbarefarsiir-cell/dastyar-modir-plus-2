# ممیزی مهندسی و ریسک‌سنجی پلتفرم دستیار مدیر پلاس (TypeScript / Node.js)

> این سند مرجع **واحد و واقعی** ممیزی مخزن فعلی (Node.js 22 + Express + React + Vite + TypeScript + Firebase/Firestore) است؛ فایل‌های قدیمی پایتون و گزارش سابق آن حذف شده‌اند.

---

## ۱. اندازه‌ی واقعی فایل‌های بزرگ پروژه (Problem #5 — Verified)

اندازه‌ها به‌طور مستقیم از درخت فایل `src/` استخراج شده‌اند:

| فایل | اندازه | نقش | وضعیت |
|---|---:|---|---|
| `src/telegramRuntime.ts` | ~272 KB | هسته اجرای ربات تلگرام، زمان‌بند، ارسال داخلی/اجتماعی و ذخیره‌سازی توکن‌ها | نیازمند تفکیک تدریجی |
| `src/client/components/SmartRoutingPanel.tsx` | ~149 KB | رابط مدیریت مسیریابی هوشمند | نیازمند تفکیک تدریجی |
| `src/client/components/PublishCenter.tsx` | ~123 KB | مرکز انتشار، ابزارهای محتوایی و زمان‌بندی | نیازمند تفکیک تدریجی |
| `src/shared/studio.ts` | ~91 KB | تایپ‌ها و قراردادهای مشترک کلاینت/سرور | پایدار (تفکیک اختیاری) |
| `src/client/components/WorkspaceChannelsPanel.tsx` | ~69 KB | مدیریت کانال‌های فضای کاری | نیازمند تفکیک تدریجی |
| `src/routes/studio.ts` | ~64 KB | مسیرهای REST استودیو و انتشار | نیازمند تفکیک تدریجی |
| `src/client/components/DomesticMessengerGuide.tsx` | ~56 KB | راهنمای پیام‌رسان‌های داخلی | پایدار |
| `src/client/firestoreService.ts` | ~52 KB | لایه دسترسی به Firestore سمت کلاینت | نیازمند تفکیک تدریجی |
| `src/client/components/PlatformAdminPanel.tsx` | ~47 KB | پنل مدیریت پلتفرم و پشتیبان‌گیری | پایدار |

---

## ۲. وضعیت موارد ممیزی (اولویت P0 تا P3)

### P0 — موارد حیاتی تولید
- [x] **P0-1: هم‌راستاسازی Dockerfile و docker-compose با Node.js 22** — بیلد چندمرحله‌ای، کاربر غیرریشه، `ffmpeg`، و بررسی سلامت `/health/ready` روی داده و ماژول‌ها.
- [x] **P0-2: اصلاح نقطه پایانی سلامت (`/health/live`, `/health/ready`, `/health`)** — بررسی واقعی آداپتور ذخیره‌سازی و وضعیت ماژول‌های ثبت‌شده.
- [x] **P0-3: پیاده‌سازی درگاه پرداخت AbanGateway به‌جای stub `501`** — ایجاد سفارش، اعتبارسنجی سروری، و محافظت در برابر پرداخت تکراری (`PAID`).
- [x] **P0-4: قفل‌گذاری و ایمن‌سازی تنظیم پیش‌فرض شبکه** — مقدار پیش‌فرض `TRANSFER_ALLOW_PRIVATE_URLS` به `"false"` تغییر یافت و اعتبارسنجی آدرس‌ها و پروکسی‌ها در `src/core/network.ts` متمرکز است.

### P1 — امنیت و معماری
- [x] **P1-1: رمزنگاری توکن‌های رله و شبکه‌های اجتماعی روی دیسک** — در `src/telegramRuntime.ts`، فیلدهای `tokens` در `relay-secrets.json` و `social-secrets.json` با `encryptSecret`/`decryptSecret` (`aes-256-gcm` با پیشوند `enc:v1:`) ذخیره می‌شوند و توکن‌های متنی قدیمی به‌طور خودکار هنگام بارگذاری خوانده و در ذخیره‌سازی بعدی رمزنگاری می‌شوند.
- [x] **P1-2: محدودیت نرخ ماندگار (Persistent Rate Limiter)** — پیاده‌سازی `src/core/rateLimit.ts` متصل به `persistence.ts` (`storageAdapter`) و جایگزینی `Map` حافظه‌ای `sendHistoryByUser` در `src/routes/studio.ts` تا شمارنده‌ها با ری‌استارت سرور از بین نروند.
- [x] **P1-3: لایه ذخیره‌سازی قابل تعویض (`STORAGE_DRIVER=file|memory`)** — تفکیک آداپتورها در `src/core/storage/` تا انتقال آینده به PostgreSQL، MySQL یا SQLite بدون تغییر ماژول‌ها انجام شود.
- [x] **P1-4: تجمیع رابط کاربری ماژول‌ها بدون تکرار** — حذف تب تکراری `modules` و جایگذاری منسجم در تب‌های `SubscriptionPanel`، `PublishCenter` و `PlatformAdminPanel`.
- [x] **P1-5: مخفی‌سازی خودکار کلیدهای حساس در پشتیبان‌گیری** — `exportSanitizedSnapshot` کلیدهای حساس را قبل از خروجی `[REDACTED]` می‌کند.

### P2 — تست، CI، مهارت‌ها و مستندسازی
- [x] **P2-1: مجموعه تست خودکار بدون وابستگی اضافی (`tests/platform.test.mjs`)** — استفاده از `node:test` و `node:assert/strict` روی کدهای کامپایل‌شده در `dist/server/` و افزودن اسکریپت `npm test`.
- [x] **P2-2: خط لوله CI در `.github/workflows/ci.yml`** — اجرای خودکار `lint`، `build`، `test` و بررسی قوانین Firestore روی Node.js 22.
- [x] **P2-3: مهارت‌های هم‌راستا با TypeScript در `.claude/skills/`** — افزودن `software-engineering-system` و `typescript-fullstack-engineering` بدون حذف فایل‌های قدیمی پایتون.
- [x] **P2-4: نقشه واحد داده‌ها (`docs/DATA_INVENTORY.md`)** — ثبت دقیق تمام منابع داده (Firestore، فایل JSON ماژول‌ها، فایل‌های runtime و حافظه موقت).
- [x] **P2-5: به‌روزرسانی `.gitignore` و `.env.example`**.
- [x] **P2-6: آمادهسازی طرح پایگاه داده رابطه‌ای و بازیابی ایمن بکاپ** — ایجاد `docs/sql/schema.sql` (جداول `users`، `workspaces`، `payments` با `NUMERIC(18,2)`، `payment_events`، `channels`، `channel_credentials`، `scheduled_posts`، `platform_kv` و...) و افزودن `importVerifiedSnapshot()` با ممانعت از بازنویسی مقادیر `[REDACTED]`.
- [x] **P2-7: سرآیندهای امنیتی پاسخ سرور و محدودسازی نرخ بازگشت درگاه پرداخت** — افزودن سرآیندهای استاندارد بدون مسدودسازی iframe در `src/server.ts` و محدودیت نرخ ماندگار در `src/routes/payments.ts`.
- [x] **P2-8: اسناد و چک‌لیست نهایی انتشار تولید** — ایجاد `docs/RELEASE_CHECKLIST.md` برای تنظیم محیط، استقرار Docker/cPanel، بررسی سلامت و آزمایش بازیابی پشتیبان. (انتقال عملی DB از JSON/Firestore به پایگاه داده نهایی هاست منوط به تصمیم مالک پروژه است.)

### P3 — بهینه‌سازی و تفکیک تدریجی فایل‌های بزرگ
- [x] **P3-1: تفکیک ماژولار `src/telegramRuntime.ts`** — ماژول‌های `src/runtime/secretsStore.ts`، `src/runtime/mediaStore.ts`، `src/runtime/scheduler.ts` و `src/runtime/relayDispatch.ts` با تست مستقل استخراج و متصل شدند.
- [x] **P3-2: تفکیک ماژولار `SmartRoutingPanel.tsx` و `PublishCenter.tsx`** — ماژول‌های `smartRouting/routingHelpers.ts`، `smartRouting/RoutingSimulatorSection.tsx`، `smartRouting/TopicCategoriesSection.tsx`، `publishCenter/watermarkCanvas.ts`، `publishCenter/PublishedPostsHistory.tsx` و `publishCenter/EditPostModal.tsx` استخراج و متصل شدند.
- [x] **P3-3: تفکیک ماژولار `src/routes/studio.ts` و `src/client/firestoreService.ts`** — مسیرهای استودیو به `src/routes/studio/{relays,schedules,telegramAdmin,runtimeConfig}.routes.ts` و تایپ‌ها/پلن‌های مشترک به `src/client/firestore/types.ts` تفکیک شدند.
- [x] **P3-5: تست کامل چرخه یکتایی پرداخت آبان‌گیت‌وی (فاز ۵)** — بررسی Verify سمت سرور، رد تراکنش نامعتبر و عدم پردازش مجدد Callback تکراری.
- [x] **P3-6: تست‌های یکپارچگی HTTP (`tests/api.test.mjs`) (فاز ۷)** — بررسی سلامت (`/health/live` و `/health/ready`)، سرآیندهای امنیتی، خطای JSON نامعتبر، مسدودسازی `401` مسیرهای محافظت‌شده و محدودیت نرخ `429` روی بازگشت پرداخت.
- [x] **P3-4: پاک‌سازی فایل‌ها و مهارت‌های قدیمی پایتون** — پوشه `.claude/skills/principal-python-engineering-system`، `deploy/`، `docs/AUDIT_REPORT.md`، `docs/00_START_HERE.md` و راهنماهای قدیمی پایتون حذف شدند و ساختار روی TypeScript یکدست شد.
- [x] **P3-7: آماده‌سازی استقرار هاست اشتراکی cPanel** — ایجاد `server.cjs` (نقطه شروع سازگار با Passenger)، `docs/sql/schema.mysql.sql` (MySQL/MariaDB ویژه phpMyAdmin) و `docs/CPANEL_DEPLOY.md`.

---

## ۳. نقشه تفکیک ایمن فایل‌های بزرگ (بدون شکستن عملکرد)

برای حفظ پایداری، هر فایل بزرگ در مراحل کوچک و قابل تست شکسته می‌شود:

1. **`src/telegramRuntime.ts` (~272 KB)**
   - `src/runtime/secretsStore.ts`: بارگذاری و ذخیره‌سازی رمزنگاری‌شده توکن‌های رله و شبکه‌های اجتماعی.
   - `src/runtime/mediaStore.ts`: خواندن، اعتبارسنجی و تبدیل بافرهای رسانه.
   - `src/runtime/scheduler.ts`: زمان‌بند کارها و فایل `scheduled-jobs.json`.
   - `src/runtime/relayDispatch.ts`: ارسال خروجی به پیام‌رسان‌های داخلی و شبکه‌های اجتماعی.
   - `src/runtime/polling.ts`: دریافت آپدیت‌ها، دستورات ربات و مدیریت Forum Topics.
2. **`src/client/components/SmartRoutingPanel.tsx` (~149 KB)**
   - جدا کردن `RuleList.tsx`، `RuleEditorForm.tsx`، `DestinationMatrix.tsx` و `routingHelpers.ts`.
3. **`src/client/components/PublishCenter.tsx` (~123 KB)**
   - جدا کردن `ComposerForm.tsx`، `InlineKeyboardBuilder.tsx`، `ScheduleControls.tsx` و `PreviewPane.tsx`.
4. **`src/routes/studio.ts` (~64 KB)**
   - جدا کردن `studio/posts.routes.ts`، `studio/schedules.routes.ts`، `studio/relays.routes.ts` و `studio/reports.routes.ts`.
5. **`src/client/firestoreService.ts` (~52 KB)**
   - جدا کردن `firestore/workspaces.ts`، `firestore/channels.ts`، `firestore/posts.ts` و `firestore/platform.ts`.

---

## ۴. اصول ایمنی و راستی‌آزمایی

- هیچ توکن یا کلید خصوصی در کد منبع قرار نمی‌گیرد و فایل‌های اسرار سمت سرور روی دیسک با کلید derived از `SECRET_KEY` رمزنگاری می‌شوند.
- هیچ تستی تا زمانی که عملاً در همین محیط اجرا و با کد خروج `0` تمام نشده باشد «موفق» گزارش نمی‌شود.
- تغییرات گسترده روی فایل‌های قدیمی بدون پوشش تست قبلی انجام نمی‌شود.
