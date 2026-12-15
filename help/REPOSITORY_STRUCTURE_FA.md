# ساختار هدف مخزن — Dastyar Manager Plus 2

**وضعیت سند:** طرح معماری مقصد؛ هنوز به معنی انتقال واقعی فایل‌های برنامه نیست.  
**شاخه:** `phase-1/repository-blueprint-and-python-source-discovery`  
**اصل ایمنی:** `main` مرجع نسخه آزمایشی متصل به Google AI Studio باقی می‌ماند. این سند هیچ فایل اجرایی فعلی را جابه‌جا یا حذف نمی‌کند.

## ۱. تصمیم معماری

| لایه | فناوری هدف | مسئولیت |
|---|---|---|
| Web | React + TypeScript + Vite | رابط کاربری، مدیریت Workspace، انتشار و گزارش |
| API | Python + FastAPI | ورودی واحد REST، احراز هویت/مجوز، اعتبارسنجی، منطق کاربردی |
| Telegram Bot | Python | دریافت Update، فرمان‌ها، تعاملات تلگرامی و اتصال به قابلیت‌های دامنه |
| Workers | Python | انتشار زمان‌بندی‌شده، پردازش رسانه، Retry و کارهای پس‌زمینه |
| Database | PostgreSQL | منبع اصلی و پایدار داده‌های کسب‌وکار |
| Queue/Cache | Redis | صف، قفل توزیع‌شده، وضعیت موقت و زمان‌بندی؛ نه منبع اصلی داده |
| Object Storage | S3-compatible storage | فایل‌های تصویر، ویدئو، اسناد و خروجی‌ها |
| Contract | REST + OpenAPI | قرارداد رسمی ارتباط UI، Bot، Worker و API |

**قاعده مالکیت داده:** PostgreSQL مرجع اصلی داده‌های عملیاتی خواهد بود. Redis فقط داده موقت/صف را نگه می‌دارد. فایل رسانه‌ای در Object Storage ذخیره می‌شود و فقط metadata و کلید فایل در PostgreSQL قرار می‌گیرد. Firebase/Firestore موجود تا پایان طراحی و اجرای انتقال، حذف یا خاموش نمی‌شود. در صورت حفظ Firebase Auth، توکن آن در API سمت سرور اعتبارسنجی و به شناسه کاربر داخلی نگاشت می‌شود؛ جزئیات نهایی پس از ممیزی قواعد و داده فعلی تثبیت خواهد شد.

## ۲. درخت پیشنهادی Repository

این درخت ساختار مقصد است؛ پوشه‌های موجود تا زمان انتقال مرحله‌ای در جای خود می‌مانند.

```text
dastyar-modir-plus-2/
├── apps/
│   └── web/                         # React + TypeScript (انتقال تدریجی UI فعلی)
│       ├── src/
│       │   ├── app/                 # bootstrap, router, providers
│       │   ├── pages/               # صفحات سطح بالا
│       │   ├── features/            # publish, workspace, channels, reports...
│       │   ├── components/          # اجزای عمومی UI
│       │   ├── services/            # API client و سرویس‌های سمت مرورگر
│       │   ├── hooks/
│       │   ├── styles/
│       │   └── types/
│       ├── public/
│       ├── tests/
│       ├── package.json
│       └── vite.config.ts
│
├── services/
│   └── api/                         # Python + FastAPI
│       ├── app/
│       │   ├── main.py              # ساخت FastAPI و ثبت Routerها
│       │   ├── core/                # config, security, logging, errors
│       │   ├── api/v1/              # REST routers و versioning
│       │   ├── dependencies/        # auth, DB session, permissions
│       │   ├── schemas/             # Pydantic request/response
│       │   └── middleware/
│       ├── tests/
│       ├── pyproject.toml
│       └── Dockerfile
│
├── services/
│   ├── telegram-bot/                # Python Bot process؛ پس از بازیابی سورس
│   │   ├── app/
│   │   │   ├── main.py
│   │   │   ├── handlers/
│   │   │   ├── keyboards/
│   │   │   ├── middlewares/
│   │   │   ├── adapters/            # Telegram transport
│   │   │   └── settings.py
│   │   ├── tests/
│   │   └── pyproject.toml
│   │
│   └── workers/                     # Python background processes
│       ├── app/
│       │   ├── main.py
│       │   ├── jobs/
│       │   ├── schedules/
│       │   ├── retries/
│       │   └── health/
│       ├── tests/
│       └── pyproject.toml
│
├── packages/
│   ├── python-domain/               # منطق دامنه مشترک و مستقل از transport
│   │   ├── dastyar_domain/
│   │   └── pyproject.toml
│   ├── api-client/                  # Client تایپ‌شده تولیدشده از OpenAPI (در صورت نیاز)
│   └── contracts/                   # قراردادها، نمونه payloadها و رویدادها
│       ├── openapi/
│       ├── events/
│       └── examples/
│
├── database/
│   ├── migrations/                  # Alembic
│   ├── seeds/                       # داده آزمایشی غیرمحرمانه
│   ├── schemas/
│   └── README.md
│
├── infrastructure/
│   ├── docker/
│   │   ├── compose/
│   │   └── Dockerfiles/
│   ├── postgres/
│   ├── redis/
│   ├── object-storage/
│   ├── reverse-proxy/
│   └── observability/
│
├── deploy/
│   ├── environments/                # فقط نمونه تنظیمات؛ بدون Secret
│   ├── scripts/
│   ├── systemd/
│   └── backup/
│
├── tests/
│   ├── integration/
│   ├── contract/
│   ├── end-to-end/
│   ├── regression/
│   └── fixtures/
│
├── docs/                            # معماری فنی برای توسعه‌دهندگان
│   ├── architecture/
│   ├── decisions/                   # ADRها
│   ├── api/
│   ├── data/
│   ├── security/
│   └── operations/
│
├── help/                            # راهنماهای فارسی کاربر/مدیر و گزارش مراحل
├── scripts/                         # ابزارهای توسعه و نگهداری مخزن
├── .github/
│   └── workflows/                   # CI؛ deploy فقط با سیاست مجزا
├── .env.example                     # نام متغیرها و مقادیر نمونه غیرمحرمانه
├── .gitignore
├── Makefile                         # فرمان‌های استاندارد توسعه/تست
├── pyproject.toml                   # تنظیمات مشترک ابزارهای Python در صورت نیاز
├── package.json                     # فقط اگر مدیریت monorepo وب لازم باشد
└── README.md
```

## ۳. قواعد مرزبندی و ارتباط

1. **Web فقط از API عمومی نسخه‌دار استفاده می‌کند.** دسترسی مستقیم مرورگر به PostgreSQL، Redis یا Object Storage ممنوع است.
2. **API مالک منطق کاربردی و مجوزهاست.** UI، Bot و Worker نباید منطق کسب‌وکار مستقل و متناقض بسازند.
3. **Bot و Worker مصرف‌کننده قابلیت‌های دامنه‌اند.** آن‌ها از لایه دامنه/سرویس‌های کاربردی استفاده می‌کنند؛ در صورت جداسازی فرایند، از قرارداد داخلی امن یا API استفاده می‌شود.
4. **انتشار غیرهم‌زمان است.** API درخواست را ثبت و Job را enqueue می‌کند؛ Worker آن را با وضعیت قابل ردیابی اجرا می‌کند.
5. **Idempotency الزامی است.** هر عملیات انتشار باید شناسه یکتا داشته باشد تا Retry باعث ارسال تکراری نشود.
6. **وضعیت Job در PostgreSQL پایدار است.** Redis صف/قفل را فراهم می‌کند؛ پس از Restart امکان بازیابی/بازسازی کارهای ناتمام باید وجود داشته باشد.
7. **رسانه از طریق URL امضاشده یا endpoint کنترل‌شده منتقل می‌شود.** مجوز، نوع، اندازه و عمر URL بررسی می‌شود.
8. **نسخه API و سازگاری عقب‌رو حفظ می‌شود.** تغییرات breaking در نسخه جدید یا با دوره deprecation انجام می‌شود.
9. **Secret وارد Git نمی‌شود.** فقط `.env.example` با placeholder و مستندات نام متغیرها ثبت می‌شود.
10. **Adapter برای سرویس‌های بیرونی** (Telegram، پیام‌رسان‌ها، شبکه‌های اجتماعی، پرداخت و Storage) جدا از منطق دامنه نگهداری می‌شود.

## ۴. مرزهای دامنه پیشنهادی

- Identity & Access: هویت، عضویت، نقش و مجوز
- Workspace & Channels: فضای کاری، کانال‌ها و اتصال مقصدها
- Content & Media: محتوا، فایل، تبدیل و metadata
- Publishing: انتشار، وضعیت ارسال، خطا و Retry
- Scheduling: زمان‌بندی، تقویم شمسی در UI و زمان استاندارد UTC در ذخیره‌سازی
- Integrations: تلگرام، پیام‌رسان‌های داخلی و شبکه‌های اجتماعی
- Subscription & Billing: پلن، اشتراک و پرداخت
- Reporting & Audit: گزارش، رویداد و ردپای تغییرات
- Platform Administration: تنظیمات سراسری و عملیات مدیریتی

این فهرست مرزبندی اولیه است؛ نام و مسئولیت دقیق هر ماژول باید با کد واقعی و جریان‌های داده تطبیق داده شود.

## ۵. سیاست مهاجرت از ساختار موجود

- پوشه‌ها و فایل‌های فعلی `src/`، `package.json` و Firebase تا زمانی که هر قابلیت جایگزین و آزموده نشده حذف یا جابه‌جا نمی‌شوند.
- `main` و Google AI Studio نسخه آزمایشی جاری را حفظ می‌کنند.
- شاخه مهاجرت محل ساخت تدریجی `apps/` و `services/` خواهد بود.
- ابتدا ساختار و قراردادها مستند می‌شوند؛ سپس یک vertical slice کوچک (مثلاً خواندن Workspace) از UI تا API و PostgreSQL ساخته و آزمایش می‌شود.
- پس از موفقیت slice، دامنه‌های بعدی منتقل می‌شوند؛ نه اینکه همه فایل‌ها یک‌باره جابه‌جا شوند.
- حذف Runtime قدیمی فقط پس از برابری قابلیت، تست رگرسیون، پشتیبان‌گیری و تأیید مالک مجاز است.

## ۶. ترتیب ایجاد واقعی پوشه‌ها

1. ایجاد اسکلت پوشه‌ها و فایل‌های توضیحی؛ بدون انتقال منطق ناشناخته.
2. افزودن پیکربندی مشترک، lint، type-check و CI بدون انتشار خودکار.
3. ایجاد API health-check و اتصال آزمایشی PostgreSQL.
4. تعریف اولین قرارداد OpenAPI و اتصال یک صفحه UI.
5. بازیابی و ممیزی سورس Python ربات؛ سپس تعیین محل دقیق انتقال آن.
6. افزودن Redis و Worker پس از تعریف چرخه Job و idempotency.
7. مهاجرت رسانه و Adapterها با تست مستقل.
8. انتقال تدریجی داده و بازنشستگی اجزای قدیمی فقط با مجوز.

## ۷. معیار پذیرش ساختار

- مسئولیت هر سرویس و جهت ارتباطات مشخص باشد.
- وابستگی Web به پیاده‌سازی داخلی Backend وجود نداشته باشد.
- API قرارداد OpenAPI معتبر ارائه دهد.
- داده اصلی در PostgreSQL و فایل در Object Storage مالک مشخص داشته باشند.
- Job پس از Restart قابل بازیابی و Retry آن ایمن باشد.
- Secret در Git نباشد.
- تست‌های unit، contract، integration و end-to-end جای مشخص داشته باشند.
- مسیر Rollback برای هر انتقال مستند باشد.
- Google AI Studio و `main` بدون تغییر ناخواسته باقی بمانند.

## ۸. وضعیت اجرا

سند معماری مقصد ثبت شده و اسکلت اولیه پوشه‌های اصلی در Repository با فایل‌های خالی `.gitkeep` ایجاد شده است. این کار صرفاً ساختار پوشه‌ها را قابل مشاهده می‌کند؛ هیچ سرویس اجرایی، برنامه Python، API، دیتابیس، صف، Docker Compose عملیاتی یا منطق ربات ساخته/اجرا نشده است. زیرپوشه‌های داخلی و فایل‌های اجرایی هر سرویس در مراحل بعدی و پس از بازیابی سورس Python و تکمیل ممیزی جریان‌های داده ایجاد می‌شوند.
