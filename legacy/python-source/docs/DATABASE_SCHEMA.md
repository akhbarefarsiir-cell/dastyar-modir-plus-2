# Database Schema (خلاصه — کد در `dastyar/models/` منبع حقیقت است)

PostgreSQL، SQLAlchemy 2.0 (async) + Alembic migrations. تمام جداول Workspace-scope ستون `workspace_id` (FK → `workspaces.id`, indexed) دارند. تمام جداول پرترافیک ایندکس مرکب `(workspace_id, created_at)` دارند.

## Platform-scope (`dastyar/models/platform.py`, `rbac.py`, `subscription.py`, `force_subscription.py`, `module.py`, `audit.py`)

- **users** — id, telegram_user_id(unique), username, full_name, status(ACTIVE/INACTIVE/SUSPENDED), created_at
- **workspaces** — id, owner_user_id(FK users), name, status, created_at *(Workspace به‌عنوان index/pointer در Platform؛ محتوای واقعی آن جداول Workspace-scope زیرند)*
- **platform_admins** — id, user_id(FK users, unique), role_id(FK roles scope=PLATFORM), is_active, two_factor_secret(nullable)
- **roles** — id, key, name, scope(PLATFORM/WORKSPACE), is_system
- **permissions** — id, key(`resource.action`), name
- **role_permissions** — role_id, permission_id
- **workspace_members** — id, workspace_id, user_id, role_id(scope=WORKSPACE), is_active
- **plans** — id, key, name, price, currency, duration_days, limits(JSON: channels/destinations/workspace_admins/transfers_per_month/storage_mb), is_active
- **subscriptions** — id, workspace_id, plan_id, status(ACTIVE/EXPIRED/CANCELLED/PENDING), started_at, expires_at
- **payments** — id, workspace_id, subscription_id(nullable), method(GATEWAY/CARD_TO_CARD/MANUAL_REQUEST), amount, status(PENDING_REVIEW/APPROVED/REJECTED/COMPLETED), receipt_file_id(nullable), reviewed_by(FK platform_admins, nullable), reviewed_at
- **mandatory_memberships** — id, kind(CHANNEL/GROUP), display_title, chat_id, invite_link, scope(ALL_USERS/NEW_USERS_ONLY/BEFORE_PURCHASE/BEFORE_SERVICE/MODULE:*/FEATURE:*), display_order, is_active
- **membership_verifications** — id, user_id, mandatory_membership_id, status(PENDING/VERIFIED/NOT_JOINED/LEFT/RECHECK_REQUIRED), checked_at
- **modules** — id, key(unique, مثل `telegram_rubika`), name, is_core
- **workspace_modules** — workspace_id, module_key, enabled, config(JSON)
- **features** — id, key(unique, مثل `force_subscription_enabled`), enabled, description
- **global_settings** — key(PK), value(JSON), description
- **platform_audit_logs** — id, platform_admin_id, action, target_type, target_id, meta(JSON), created_at *(بدون DELETE برای غیر Super Admin)*
- **error_logs** — id, workspace_id(nullable), scope(PLATFORM/WORKSPACE), source, message, traceback_summary, created_at

## Workspace-scope (`dastyar/models/workspace.py`, `content.py`, `telegram_rubika.py`)

- **channels** — id, workspace_id, name, platform(TELEGRAM), chat_id, is_active *(معادل Destination داخلی برای انتشار مستقیم)*
- **destinations** — id, workspace_id, channel_id(FK, nullable برای مقصدهای غیر-Channel داخلی)
- **templates** — id, workspace_id, name, content_type(TEXT/PHOTO/VIDEO/EXCLUSIVE/STORY_SINGLE/STORY_FIVE/STORY_MULTISLIDE/VIDEO_COVER), config(JSON), is_active
- **formatting_rules** — id, workspace_id, template_id(nullable), kind(CAPTION_LINE_REMOVAL/SIGNATURE_FOOTER/REGEX_LINE/MEDIA_SOURCE_LINE/TITLE_PHRASE_STRIP/CONTINUATION_LINK/TITLE_EMOJI), payload(JSON)
- **contents** — id, workspace_id, created_by(user_id), content_type, raw_payload(JSON: text/media refs), status(DRAFT/PENDING_APPROVAL/APPROVED)
- **publishing_jobs** — id, workspace_id, content_id, channel_ids(JSON list), template_id(nullable), schedule_mode(IMMEDIATE/SCHEDULED/RECURRING/MANUAL_APPROVAL), run_at, recurrence(JSON), status(PENDING/PROCESSING/PUBLISHED/FAILED/RETRYING), retry_count, next_run_at(indexed)
- **workspace_settings** — workspace_id, key, value(JSON)
- **workspace_audit_logs** — id, workspace_id, actor_user_id, action, target_type, target_id, meta(JSON), created_at
- **monitoring_groups** — id, workspace_id, chat_id, is_active

### Internal messenger links (Optional Modules: Rubika / Bale / Eitaa)

Per-channel mirroring only — `channels.rubika_destination_id`/
`bale_destination_id`/`eitaa_destination_id` each independently link a
Channel straight to one of these; there is no separate external-source
monitoring/relay pipeline (a duplicate one existed and was removed).

- **rubika_destinations** — id, workspace_id, name, rubika_chat_id, bot_token_ref, proxy_url(nullable), template_id(nullable)
- **bale_destinations** — id, workspace_id, name, bale_chat_id, bot_token_ref, proxy_url(nullable)
- **eitaa_destinations** — id, workspace_id, name, eitaa_chat_id, bot_token_ref, proxy_url(nullable)

### Transfer bots (Transfer Protocol v1)

A Workspace pairs with standalone transfer bots (separate repos:
domestic-messenger-transfer-bot, whatsapp-transfer-bot); after each Telegram
publish the post is handed to every destination a Channel is linked to
(`services/transfer_service.relay_published_content`, Idempotency-Key
`dastyar:<job_id>:<channel_id>`).

- **transfer_connections** — id, workspace_id, name, base_url, service_kind, remote_client_id, api_key_enc, webhook_secret_enc *(Fernet, key derived from `SECRET_KEY`)*, last_error(nullable)
- **channel_transfer_links** — id, workspace_id, channel_id (FK, ON DELETE CASCADE), connection_id (FK, ON DELETE CASCADE), remote_destination_id, destination_name, messenger; unique (channel_id, connection_id, remote_destination_id)

### Queue (infra-shared)

- **queue_jobs** — id, queue_name, job_type, payload(JSON), status(PENDING/PROCESSING/DONE/FAILED/DEAD), attempts, max_attempts, run_at, workspace_id(nullable) *(Bookkeeping تکمیلی روی صف Redis/arq؛ خود صف در Redis است، این جدول برای Dashboard/Audit است)*

## قواعد سخت

1. هر FK به یک جدول Workspace-scope باید همراه `workspace_id` یکسان باشد (Composite constraint در سطح سرویس چک می‌شود؛ تست در `tests/test_tenant_isolation.py`).
2. هیچ ستون Secret/Token خام در Log/AuditLog ذخیره نمی‌شود (فقط Reference/ID).
3. جداول Platform هرگز `workspace_id` به‌عنوان کلید فیلتر امنیتی نمی‌گیرند مگر برای Reporting Join صریح از سمت Platform Admin با Permission بالا.


## Redesign Notes

### Integrity debt

`PublishingJob.channel_ids` and `TransferRoute.destination_ids` are JSON arrays. They are not true relational foreign keys and therefore cannot prevent:
- references to deleted channels
- cross-workspace IDs
- duplicate IDs
- referential drift

### Target tables

```text
publishing_job_destinations
- publishing_job_id FK
- channel_id FK
- workspace_id FK
- unique(publishing_job_id, channel_id)
- composite consistency constraints

transfer_route_destinations
- route_id FK
- destination_id FK
- workspace_id FK
- unique(route_id, destination_id)
```

### Financial fields

`Plan.price` and `Payment.amount` should be `NUMERIC(18,2)` with application-level `Decimal`.

### Lifecycle

The current purge service deletes database rows but must also account for:
- queued Redis jobs
- local/object storage assets
- external side effects already published
- audit/retention requirements
