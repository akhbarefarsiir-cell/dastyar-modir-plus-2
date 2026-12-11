# بسته نهایی بازطراحی‌شده دستیار مدیر
## Final Redesigned Project Package

> **نسخه بازطراحی معماری و آماده‌سازی برای توسعه کنترل‌شده با Claude Code**
>
> این فایل نقطه شروع پروژه است. قبل از تغییر کد، ابتدا این سند و سپس `CLAUDE.md`، `docs/PROJECT.md`، `docs/REQUIREMENTS.md` و `docs/WORKFLOWS.md` را بخوانید.

## 🇮🇷 فارسی — این بسته چگونه آماده شده است؟

این پروژه ابتدا به‌صورت کامل از روی فایل ZIP بررسی شد: ساختار Python، مدل‌های SQLAlchemy، Migrationهای Alembic، سرویس‌ها، Handlerهای Telegram، Worker/Queue، API، تست‌ها، تنظیمات و اسناد موجود.

بازطراحی بر اساس این ترتیب انجام شده است:

```text
ایده و هدف محصول
      ↓
Requirements / نیازمندی‌ها
      ↓
Workflow / مسیرهای کاربر و سیستم
      ↓
Architecture / معماری
      ↓
Tenant & RBAC / امنیت چندمستأجری
      ↓
Data Model / مدل داده
      ↓
API & Integrations
      ↓
Error Handling
      ↓
Testing Strategy
      ↓
Roadmap
      ↓
CLAUDE.md / قوانین Claude Code
      ↓
Implementation
      ↓
Verification / Test + Lint + Type Check + Review
      ↓
Deployment + Monitoring
```

### قالب نهایی پیشنهادی

```text
/
├── CLAUDE.md
├── README.md
├── .env.example
├── docs/
│   ├── 00_START_HERE.md
│   ├── PROJECT.md
│   ├── REQUIREMENTS.md
│   ├── MENU_STRUCTURE.md
│   ├── WORKFLOWS.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SCHEMA.md
│   ├── API.md
│   ├── SECURITY.md
│   ├── ERROR_HANDLING.md
│   ├── TESTING.md
│   ├── ROADMAP.md
│   ├── DECISIONS.md
│   ├── AUDIT_REPORT.md
│   ├── FEATURE_INVENTORY.md
│   ├── FEATURE_MAPPING.md
│   └── DEPLOYMENT.md
├── dastyar/
├── alembic/
├── tests/
├── scripts/
└── .github/
```

### مهم‌ترین اصلاحات معماری

1. اسناد قدیمی که از مسیر `platform/...` به‌عنوان source of truth صحبت می‌کردند با ساختار واقعی `dastyar/...` همسان‌سازی شدند.
2. وضعیت Roadmap از «کامل» به وضعیت قابل اثبات و مرحله‌ای تبدیل شد؛ قابلیت‌هایی که فقط اسکلت دارند دیگر Completed تلقی نمی‌شوند.
3. مشکل جدی `Float` برای پول شناسایی و برای نسخه بعدی به `NUMERIC/Decimal` منتقل شد.
4. `channel_ids` و `destination_ids` که به‌صورت JSON نگهداری می‌شوند و FK واقعی ندارند، به‌عنوان بدهی معماری ثبت شدند؛ طراحی نهایی باید association table داشته باشد.
5. الگوی Queue/DB به‌عنوان نقطه حساس تراکنشی ثبت شد: enqueue شدن Redis قبل از commit دیتابیس می‌تواند race ایجاد کند؛ راهکار نهایی Outbox/Dispatcher است.
6. `scheduling_tick` و job claiming به‌عنوان نقطه حساس concurrency ثبت شد؛ برای production باید claim اتمیک و `SKIP LOCKED`/idempotency وجود داشته باشد.
7. مسیرهای worker و publishing از نظر tenant isolation، idempotency و retry به‌صورت مستقل در Workflow/Testing تعریف شدند.
8. 2FA در Bot وجود دارد، اما مسیر API باید نیز یک step-up/2FA claim یا session جدا داشته باشد؛ صرف وجود TOTP در مدل کافی نیست.
9. lifecycle purge به‌عنوان عملیات مخرب و غیرقابل بازگشت با safeguards، audit و retention policy بازتعریف شده است.
10. تست واقعی محیط فعلی انجام شد: `compileall` موفق بود؛ اجرای pytest به‌علت نبودن dependencyهای Python در محیط اجرای بررسی متوقف شد و این موضوع به‌عنوان **NOT VERIFIED** ثبت شده است. نصب dependency نیز به‌علت نبود دسترسی شبکه ممکن نبود. بنابراین هیچ ادعای «همه تست‌ها سبز هستند» در این بسته داده نشده است.

## 🇬🇧 English — How this package was prepared

The uploaded ZIP was audited across the Python source tree, SQLAlchemy models, Alembic migrations, services, Telegram handlers, queue/worker layer, APIs, configuration, tests, and documentation.

The redesign follows this engineering order:

```text
Product Goal
  → Requirements
  → Workflows
  → Architecture
  → Tenant/RBAC Security
  → Data Model
  → API/Integrations
  → Error Handling
  → Testing Strategy
  → Roadmap
  → Claude Code Rules
  → Implementation
  → Verification
  → Deployment/Monitoring
```

The package intentionally separates **what the product must do** from **how it is implemented** and from **the order in which it should be built**.

### How the files were created

- `PROJECT.md`: product boundary, actors, goals, non-goals and success criteria.
- `REQUIREMENTS.md`: functional/non-functional requirements with acceptance criteria.
- `MENU_STRUCTURE.md`: Telegram UI/menu contract.
- `WORKFLOWS.md`: happy paths, validation, errors, retries, queue and audit behavior.
- `ARCHITECTURE.md`: system components and boundaries.
- `DATABASE_SCHEMA.md`: data model plus known integrity limitations.
- `API.md`: API contracts and authentication rules.
- `SECURITY.md`: secrets, tenant isolation, RBAC, 2FA and destructive actions.
- `ERROR_HANDLING.md`: error taxonomy and retry policy.
- `TESTING.md`: unit/integration/E2E/security/load strategy.
- `ROADMAP.md`: implementation order and Definition of Done.
- `DECISIONS.md`: architectural decisions and accepted trade-offs.
- `AUDIT_REPORT.md`: findings from the current codebase.
- `CLAUDE.md`: operating rules for Claude Code so implementation remains controlled.

**Rule:** Claude Code should not implement a feature directly from a vague request. It should first map the request to requirements, workflow, architecture, tests and Definition of Done.
