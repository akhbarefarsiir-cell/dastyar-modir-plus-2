# فهرست راهنمای ماژول‌های دستیار مدیر پلاس

هر ماژول در این پلتفرم یک پوشه مستقل در `src/modules/`، یک کارت اختصاصی در `src/client/modules/` و یک فایل راهنمای جداگانه در این پوشه دارد تا نگهداری، آموزش و تغییر فقط یک بخش خاص بسیار ساده باشد.

| ماژول | مسیر کد سرور | محل در رابط کاربری | راهنمای اختصاصی |
|---|---|---|---|
| زیرساخت هسته و دیتابیس قابل تعویض | `src/core/` | کل پلتفرم | [core-infrastructure.md](core-infrastructure.md) |
| درگاه پرداخت آبان‌گیت‌وی | `src/modules/payments/` | تنظیمات و اشتراک ← درگاه آبان‌گیت‌وی | [payments.md](payments.md) |
| تأیید دومرحله‌ای (TOTP) | `src/modules/security2fa/` | تنظیمات و اشتراک ← تأیید دومرحله‌ای | [security2fa.md](security2fa.md) |
| تیم و سطح دسترسی (RBAC) | `src/modules/rbac/` | تنظیمات و اشتراک ← تیم و دسترسی | [rbac.md](rbac.md) |
| بکاپ امن و ربات گزارش | `src/modules/backup/` | مدیریت کل ← بکاپ و گزارش | [backup.md](backup.md) |
| اعلان روشن/خاموش سرور | `src/modules/lifecycle/` | پیام خودکار به سوپرادمین در تلگرام | [lifecycle.md](lifecycle.md) |
| روبیکا، آیگپ، پراکسی و وبهوک | `src/modules/messaging/` | تنظیمات و اشتراک ← پیام‌رسان‌ها و ربات انتقال | [messaging.md](messaging.md) |
| ربات‌های انتقال داخلی و واتس‌اپ | `src/modules/transferBots/` | تنظیمات و اشتراک ← پیام‌رسان‌ها و ربات انتقال | [transfer-bots.md](transfer-bots.md) |
| ابزارهای محتوا و استوری خبری | `src/modules/contentTools/` | انتشار ← ابزارهای محتوای اختصاصی و استوری | [content-tools.md](content-tools.md) |
| هاست اشتراکی و تعویض دیتابیس | `src/core/storage/` | تنظیمات `.env` (`STORAGE_DRIVER`) | [portability-hosting.md](portability-hosting.md) |

## الگوی کوتاه برای دستور دادن روی فقط یک ماژول

> «فقط روی ماژول `src/modules/<نام>/` و کارت `src/client/modules/<Name>Card.tsx` و راهنمای `help/modules/<نام>.md` کار کن. به هیچ فایل دیگری دست نزن و در پایان build و lint را اجرا کن.»
