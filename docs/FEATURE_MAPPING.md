# Feature Mapping — `Old Bot Feature → New Architecture Component`

خروجی Phase 1 (بند ۶۲). نگاشت مستقیم از `docs/FEATURE_INVENTORY.md` به کامپوننت‌های معماری جدید (`docs/ARCHITECTURE.md`).

```
channel_manager.py (Bot B, JSON تک‌مستأجری)          → Workspace Channel Management  (dastyar/models/workspace.py: Channel)
Topic-based Routing + Broadcast Groups (Bot B)        → Route Engine                  (dastyar/models/content.py: TransferRoute نوع DIRECT)
thread_all / general_settings_topic_id (Bot B)        → Bot Menu مبتنی بر Inline Keyboard (dastyar/bot/handlers/*) — Topic ثابت حذف شد
clean_caption.py + content_rules_manager.py (Bot B)   → FormattingRule / ContentRule per-Route  (dastyar/models/content.py, dastyar/content/caption_rules.py)
logo_utils.py (Bot B)                                 → dastyar/content/image_processing.py (سرویس Watermark/Resize/Crop عمومی، بدون AI)
exclusive_content.py (Bot B)                           → Template (content_type=EXCLUSIVE, پارامترهای mode در Template.config)
story_generator.py (Bot B)                             → Template (content_type=STORY_*، رندر در dastyar/content/story_render.py)
Preview/Confirm/Edit Workflow (Bot B, forward_realtime)→ Publishing Engine → PublishingJob(status=DRAFT/PENDING_APPROVAL) + dastyar/bot/handlers/publish.py
زمان‌بندی فوری/تاخیردار/تکرارشونده (Bot B)             → Scheduling  (PublishingJob.schedule_* + dastyar/queue با arq)
promo_topic_id / محتوای تبلیغاتی تکرارشونده (Bot B)    → Route/Content عادی با Schedule.recurrence
topic_messaging.py (گزارش به تاپیک ثابت) (Bot B)       → Monitoring Module + AuditLog/ErrorLog + Workspace Monitoring Group (اختیاری)
state_store.py (Bot B، Lock حافظه‌ای)                  → Redis-backed bot session/editor-lock  (dastyar/bot/state.py)
تقویم هجری Morning Template (Bot B)                    → Helper در Template Engine (اختیاری، نه Core)
ADMIN_USER_IDS / SUPER_ADMIN_IDS (Bot B)               → PlatformAdmin + WorkspaceMember + Role + Permission (dastyar/models/rbac.py)

telegram_bot.py (Bot A, یک Source ثابت)                → TelegramSource چندگانه  (dastyar/models/telegram_rubika.py) — Optional Module
rubika_client.py (Bot A)                                → dastyar/modules/telegram_rubika/rubika_client.py (بدون تغییر منطق، فقط چندمستأجری)
formatting.py (Bot A، Markdown⇄HTML)                    → dastyar/modules/telegram_rubika/formatting.py + FormattingRule
bridge.py + MessageMap (Bot A)                          → TransferRoute + MessageMap per-route  (dastyar/modules/telegram_rubika/transfer_engine.py)
scheduler.py (APScheduler, Bot A)                       → Queue/Worker مشترک پلتفرم (arq) — TransferJob
storage.py (SQLite, Bot A)                               → جداول مرکزی PostgreSQL (TransferJob, MessageMap) — بدون فایل جدا
rubika_webhook.py (Bot A)                                → Workspace/Module API با Secret Path per-Destination (dastyar/api/webhook_api.py)
پراکسی SOCKS5/HTTP اختصاصی روبیکا (Bot A)               → RubikaDestination.proxy_url (per-Destination Config)

— بدون معادل قدیمی (کاملاً جدید، مختص SaaS) —
                                                        → Platform / Workspace split                (بند ۴، ۴۶)
                                                        → User, Subscription, Plan, Payment           (بند ۲۰–۲۲)
                                                        → MandatoryMembership, MembershipVerification (Force Subscription، بند ۱۳–۱۸)
                                                        → Module / Feature Flag registry              (بند ۲۳،۲۴،۵۷)
                                                        → Platform Audit Log / Workspace Audit Log     (بند ۴۳،۴۴)
                                                        → AI Extension Point (بدون پیاده‌سازی)         (بند ۴۸)
```

نکات نگاشت:
- هیچ آی‌دی کانال/گروه/تاپیک/توکنی از دو ربات مستقیماً وارد کد جدید نشده — همه به‌عنوان **داده Seed نمونه** یا کاملاً کنار گذاشته شدند (طبق بند ۳: ممنوعیت Hard-Code).
- منطق‌های خالص و بدون وابستگی به توپولوژی خاص (فرمت‌دهی متن، واترمارک، کلاینت Rubika با retry، رندر استوری) عیناً یا با حداقل تغییر پورت شدند.
- منطق‌های وابسته به یک گروه/تاپیک/کانال ثابت (بیشترین بخش `forward_realtime.py`) به مدل عمومی Route/Template/Schedule بازطراحی شدند.
