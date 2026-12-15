# Feature Inventory — تحلیل کامل دو ربات موجود

این سند خروجی Phase 1 (بند ۶۱ پرامپت) است: تحلیل کامل دو ربات فعلی قبل از هرگونه کدنویسی روی پلتفرم جدید.

مرجع کد بررسی‌شده:
- **ربات اول / Bot A — `telegram_rubika_bridge`**: پل انتقال Telegram ⇄ Rubika (`src/bridge.py`, `rubika_client.py`, `telegram_bot.py`, `formatting.py`, `scheduler.py`, `storage.py`, `rubika_webhook.py`)
- **ربات دوم / Bot B — `telegram_management` (forward_realtime)**: ربات مدیریت/دریافت/پردازش/انتشار محتوا در کانال‌های تلگرام (`forward_realtime.py` ~10k خط + `channel_manager.py`, `content_rules_manager.py`, `clean_caption.py`, `exclusive_content.py`, `story_generator.py`, `logo_utils.py`, `topic_messaging.py`, `state_store.py`)

ستون‌ها دقیقاً طبق بند ۶۱: نام، مبدأ، عملکرد فعلی، وابستگی، مشکل، حفظ‌شدنی؟، بازطراحی؟، ادغام؟، سطح، Optional/Core.

## گروه ۱ — مدیریت کانال و روتینگ (Bot B)

| # | قابلیت | مبدأ | عملکرد فعلی | وابستگی فعلی | مشکل فعلی | حفظ | بازطراحی | ادغام | سطح جدید | نوع |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `channel_manager.py` — CRUD کانال در `channels.json` | B | افزودن/حذف/ویرایش/فعال‌سازی کانال با شناسه، مقصد، تاپیک، واترمارک، امضا، برچسب گزارش | فایل JSON تک‌مستأجری، یک گروه فورومی ثابت (`group_id`) | تک‌کاربره؛ کانال‌ها Hard-Code به یک گروه مدیریتی؛ بدون Isolation | ✅ منطق CRUD | باید DB-backed و Per-Workspace شود | Workspace Channel Management | Workspace | Core |
| 2 | مسیر‌دهی بر اساس Topic (`topic_id`/`topic_id2`) و Broadcast Groups | B | نگاشت «تاپیک گروه مدیریتی» → «۱ یا چند کانال مقصد»؛ دو گروه مدیریتی موازی | آی‌دی‌های گروه/تاپیک Hard-Code در `config.py` | کاملاً وابسته به توپولوژی خاص این پروژه | ⚠️ مفهوم مسیر (Route) حفظ می‌شود، مکانیزم Topic حذف می‌شود | بله — به `TransferRoute`/`PublishingRoute` عمومی تبدیل شود | Route Engine | Workspace / Route | Core |
| 3 | تاپیک عمومی «ارسال به همه» (`thread_all`) | B | یک شناسه ثابت که یعنی «به همه کانال‌های فعال بفرست» | Hard-Code | همان بالا | ⚠️ مفهوم | به گزینه «انتشار در همه کانال‌های Workspace» تبدیل شود | Direct Content / Publishing | Workspace | Core |
| 4 | `general_settings_topic_id` — پنل مدیریت داخل گروه | B | دستورات مدیریتی فقط داخل یک تاپیک خاص فعال‌اند | Hard-Code به یک تاپیک | UI محدود به Telegram Topics، غیرقابل تعمیم | ❌ مکانیزم | بله — با منوی Bot عادی (Inline Keyboard) جایگزین شود | Workspace Admin Panel (Bot Menu) | Workspace | Core |

## گروه ۲ — پردازش و پاکسازی محتوا (Bot B)

| # | قابلیت | مبدأ | عملکرد | وابستگی | مشکل | حفظ | بازطراحی | ادغام | سطح | نوع |
|---|---|---|---|---|---|---|---|---|---|---|
| 5 | `clean_caption.py` — پاکسازی کپشن (حذف لینک/امضای مبدأ، نرمال‌سازی اعداد فارسی، نیم‌فاصله، ایموجی خودکار تیتر) | B | ۱۰۴۴ خط قواعد متنی | فایل‌های JSON قواعد سراسری، مشترک بین همه کانال‌ها | قواعد سراسری‌اند نه Per-Workspace/Per-Route | ✅ کامل (موتور متنی ارزشمند) | به `ContentRule`/`FormattingRule` per-Route تبدیل شود | Formatting Rules (بند ۲۹) | Route/Template | Core |
| 6 | `content_rules_manager.py` — CRUD قواعد پاکسازی از داخل ربات | B | افزودن/حذف/جستجوی قواعد در `content_rules.json` | تک‌مستأجری | همان بالا | ✅ منطق CRUD | تبدیل به CRUD روی جدول `FormattingRule` | Template System | Workspace | Core |
| 7 | `logo_utils.py` — افزودن واترمارک/لوگو به تصویر | B | Resize نسبی + Paste با ۴ موقعیت (br/bl/tl/tr)، حفظ EXIF orientation | مسیر فایل لوکال | واترمارک ویدیو غیرفعال (فقط کپی) | ✅ کامل، بدون AI | به سرویس `image_processing` عمومی + پشتیبانی ویدیو در Queue | Publishing Engine → Processing (بند ۳۶) | Workspace/Template | Core |
| 8 | `exclusive_content.py` — ۴ حالت قالب‌بندی محتوای اختصاصی (اخبار کوتاه/بدون لینک/با لینک/کاغذ خبر) | B | قالب‌های متنی چندحالته با استخراج لینک | Hard-Code به یک کانال خاص (ایسکانیوز) | منطق فقط برای یک کاربر خاص | ⚠️ الگو | تبدیل به Template قابل‌تعریف توسط کاربر (نوع محتوا + قالب) | Template System | Workspace/Template | Core |
| 9 | `story_generator.py` — رندر تصویر استوری (تک‌خبر/۵خبر/Multi-slide/Video Cover) با فونت/رنگ/Layout | B | رندر PIL روی قالب‌های آماده (`story_templates/`) | فونت/قالب لوکال Hard-Code | بدون AI (مطابق نیازمندی)؛ فقط باید Per-Workspace/Template شود | ✅ کامل، بدون AI | تبدیل قالب‌های ثابت به `Template` قابل مدیریت | Template System (بند ۳۵) | Workspace/Template | Core (Optional به‌عنوان Template Type) |

## گروه ۳ — Workflow انتشار محتوا (Bot B)

| # | قابلیت | مبدأ | عملکرد | وابستگی | مشکل | حفظ | بازطراحی | ادغام | سطح | نوع |
|---|---|---|---|---|---|---|---|---|---|---|
| 10 | دریافت پیام از تاپیک/فوروارد و Preview + دکمه تأیید/ویرایش/لغو (`_cb_mconfirm`, `_cb_mcancel`, `_cb_editcap`, ...) | B | Workflow کامل Preview قبل از انتشار، ویرایش کپشن/مدیا، ادیت آلبوم | State در حافظه/`state_store.py`، تک‌پردازشی | بدون Queue واقعی؛ Freeze احتمالی روی عملیات سنگین | ✅ Workflow ارزشمند | باید از طریق Queue/Worker غیرهمزمان شود | Direct Content + Publishing Engine (بند ۳۳،۳۷) | Workspace | Core |
| 11 | زمان‌بندی فوری/تاخیردار/زمان‌بندی‌شده/تکرارشونده (`_cb_msched*`, `_cb_mrecurring`, `_awi_rec_custom_hour`) | B | انتخاب ساعت/تاریخ/تکرار روزانه با Inline Keyboard | State حافظه‌ای | بدون Persistent Job Queue واقعی (ریست با ری‌استارت احتمالی) | ✅ منطق UX | به `PublishingJob` با Queue واقعی (بند ۳۸،۳۹) | Scheduling | Workspace | Core |
| 12 | محتوای تبلیغاتی/تکرارشونده (`promo_topic_id`, `_cb_promo*`) | B | ارسال محتوای تبلیغاتی به چند کانال با زمان‌بندی تکرارشونده | تاپیک Hard-Code | همان بالا | ✅ مفهوم | تبدیل به نوع Route/Content معمولی با Recurring Schedule | Scheduling + Publishing | Workspace | Core |
| 13 | ویرایش/حذف واترمارک روی پیام از قبل ارسال‌شده (`_cb_mwmpos*`) | B | تغییر موقعیت واترمارک پس از انتشار با ادیت پیام | — | — | ✅ | همان به‌صورت Post-publish edit در Publishing Engine | Publishing Engine | Workspace | Core |
| 14 | گزارش‌دهی به تاپیک گزارش (`topic_message.py`, `report_chat_id`) | B | ارسال گزارش وضعیت انتشار به یک تاپیک ثابت | Hard-Code chat/topic؛ حل باگ `top_msg_id` تلگرام | فقط Telegram Topic، غیرقابل تعمیم | ✅ منطق retry/backoff فایل‌محور | تبدیل به Monitoring Group + ErrorLog/AuditLog عمومی | Monitoring Module (بند ۴۲) | Workspace | Core |
| 15 | `state_store.py` — نگهداری وضعیت پیام‌های در حال ویرایش/Pending | B | قفل ویرایشگر (Editor Lock)، ذخیره State موقت | حافظه/فایل، تک‌کاربره | Concurrency ضعیف در مقیاس | ✅ مفهوم Lock لازم است | به Redis-backed session state تبدیل شود | Core / Bot Session | Platform (Infra) | Core |
| 16 | تقویم هجری قمری محاسباتی برای بلوک «صبحانه/Morning» | B | محاسبه تاریخ قمری با افست دستی | Hard-Code افست | Utility محدود به یک Template خاص | ⚠️ اختیاری | به‌صورت Helper در Template Engine (نه Core) | Template System | Workspace/Template | Optional |

## گروه ۴ — پل Telegram → Rubika (Bot A)

| # | قابلیت | مبدأ | عملکرد | وابستگی | مشکل | حفظ | بازطراحی | ادغام | سطح | نوع |
|---|---|---|---|---|---|---|---|---|---|---|
| 17 | `telegram_bot.py` — دریافت `channel_post` از یک کانال تلگرام | A | Polling روی یک کانال تلگرام واحد | یک Source Hard-Code در `.env` | تک‌Source | ✅ منطق دریافت | تبدیل به `TelegramSource` چندگانه Per-Workspace | Telegram→Rubika Module (بند ۲۵) | Workspace/Module | **Optional** |
| 18 | `rubika_client.py` — کلاینت HTTP روبیکا (send/edit/delete/getChat) با retry نمایی (`tenacity`) | A | Wrapper کامل روی Rubika Bot API v3 | یک توکن/چت ثابت | تک‌Destination | ✅ کامل، مستقیماً قابل استفاده | تبدیل توکن/چت به `RubikaDestination` چندگانه | Telegram→Rubika Module (بند ۲۶) | Workspace/Module | **Optional** |
| 19 | `formatting.py` — تبدیل دوطرفه Markdown شبه‌روبیکا ⇄ HTML تلگرام | A | Bold/Italic/Underline/Code/Strike | مستقل، بدون وابستگی سخت | نامشخص بودن رندر واقعی روی بات رسمی روبیکا (مستند شده) | ✅ کامل | بدون تغییر، به `FormattingRule` Route متصل شود | Formatting Rules (بند ۲۹) | Route | **Optional** |
| 20 | `bridge.py` — منطق اصلی نگاشت پیام، map کردن message_id | A | اتصال دو طرف + `MessageMap` (SQLite) برای جلوگیری از Loop/تکرار | یک Source↔Destination ثابت | تک Route؛ بدون چندگانگی | ✅ مفهوم Duplicate Prevention | تبدیل به `TransferRoute` + `MessageMap` per-Route چندمستأجری | Transfer Route Engine (بند ۲۷،۳۱) | Route | **Optional** |
| 21 | `scheduler.py` (APScheduler) — ارسال فوری/تاخیردار/زمان‌بندی‌شده روی Rubika | A | صف ارسال با تاخیر یا زمان دقیق | حافظه/SQLite تک‌پردازشی | بدون Worker مقیاس‌پذیر | ✅ مفهوم | به `PublishingJob`/`TransferJob` روی Queue مشترک (بند ۳۹،۴۰) | Queue/Worker | Platform (Infra) | **Optional** |
| 22 | `storage.py` (SQLite) — نگاشت پیام + جدول زمان‌بندی | A | ذخیره Local SQLite | تک‌فایلی، بدون Isolation چندمستأجری | نیاز به DB مرکزی Multi-Tenant | ✅ ساختار داده | به جداول `TransferJob`/`MessageMap` در DB مرکزی | Database | Platform | **Optional** |
| 23 | `rubika_webhook.py` (FastAPI) — دریافت Webhook از روبیکا با Fallback به Polling | A | Endpoint امن (بدون Secret Path فعلاً) | Hard-Code یک Webhook | نبود اعتبارسنجی امضا (مستند‌شده در RUBIKA_BRIDGE.md) | ✅ مفهوم | Endpoint per-Destination با Secret Path در Workspace API | Telegram→Rubika Module | Workspace/Module | **Optional** |
| 24 | پراکسی SOCKS5/HTTP اختصاصی برای ترافیک روبیکا (محدودیت جغرافیایی IP) | A | تنظیم Proxy در `.env` | Global تنظیم واحد | باید Per-Destination/Per-Workspace قابل تنظیم شود | ✅ نیاز واقعی زیرساختی مستند‌شده | Config سطح Module/Destination | Telegram→Rubika Module | Workspace/Module | **Optional** |

## گروه ۵ — احراز هویت/دسترسی (هر دو ربات)

| # | قابلیت | مبدأ | عملکرد | وابستگی | مشکل | حفظ | بازطراحی | ادغام | سطح | نوع |
|---|---|---|---|---|---|---|---|---|---|---|
| 25 | `ADMIN_USER_IDS` / `SUPER_ADMIN_IDS` (Bot B) | B | لیست ثابت آی‌دی عددی مجاز به دستورات مدیریتی | Hard-Code در `config.py` | بدون Role/Permission واقعی؛ بدون Workspace | ⚠️ مفهوم نقش لازم است | جایگزین با `PlatformAdmin`/`WorkspaceMember` + `Role`/`Permission` (بند ۹–۱۲،۴۱) | Core Auth/RBAC | Platform + Workspace | Core |

**نتیجه تحلیل**: هیچ‌کدام از دو ربات مفهوم «کاربر»، «Workspace»، «اشتراک»، «Force Subscription»، «Plan/Payment» یا «Multi-Tenant Isolation» ندارند — این‌ها کاملاً جدید و ویژه پلتفرم SaaS هستند و معادلی در کد قدیمی برای Mapping ندارند (بند ۶۲، ردیف‌های Global-only در سند Mapping).
