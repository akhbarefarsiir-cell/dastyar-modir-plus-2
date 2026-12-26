# معماری ماژولار دستیار مدیر پلاس (TypeScript)

این پلتفرم بر پایه معماری **Core + Isolated Feature Modules (Registry Pattern)** طراحی شده تا افزودن یا ویرایش یک قابلیت جدید بدون دستکاری بخش‌های دیگر انجام شود.

## ساختار پوشه‌ها

```text
src/
├── core/                         # زیرساخت مشترک و بی‌اطلاع از جزئیات بیزینس
│   ├── types.ts                  # قرارداد استاندارد هر ماژول (PlatformModule)
│   ├── moduleRegistry.ts         # بارگذاری خودکار Routerها و Health ماژول‌ها
│   ├── persistence.ts            # ذخیره اتمیک JSON با تفکیک namespace و مخفی‌سازی توکن در بکاپ
│   ├── crypto.ts                 # رمزنگاری AES-256-GCM، مقایسه امن و تولید کد یک‌بارمصرف
│   └── network.ts                # اعتبارسنجی امن URL و پراکسی (جلوگیری از SSRF)
│
├── modules/                      # ماژول‌های مستقل سرور (هر کدام کم‌حجم و خودبسنده)
│   ├── index.ts                  # تنها نقطه ثبت ماژول‌های سرور (PLATFORM_MODULES)
│   ├── payments/                 # درگاه پرداخت AbanGateway (ساخت فاکتور + تأیید idempotent)
│   ├── security2fa/              # تأیید دومرحله‌ای RFC 6238 TOTP + کد بازیابی + نشست امن
│   ├── rbac/                     # اعضای فضای کاری و نقش‌ها (OWNER/ADMIN/EDITOR/VIEWER)
│   ├── backup/                   # بکاپ امن بدون کلید/توکن، زمان‌بندی و ارسال به ربات گزارش
│   ├── lifecycle/                # پیام روشن/خاموش‌شدن سرور به مدیر پلتفرم در تلگرام
│   ├── messaging/                # آداپتور روبیکا (Metadata)، آیگپ (TextSigns)، پراکسی و وبهوک امن
│   ├── transferBots/             # کد اتصال یک‌بارمصرف ربات انتقال داخلی و واتس‌اپ
│   └── contentTools/             # قالب‌بندی ۴حالته اخبار اختصاصی، تاریخ هجری و کارت استوری SVG
│
└── client/
    └── modules/                  # ماژول‌های مستقل رابط کاربری
        ├── PlatformModulesHub.tsx # تنها نقطه ثبت تب‌های ماژولار در UI (MODULE_TABS)
        ├── PaymentsCard.tsx
        ├── Security2FACard.tsx
        ├── WorkspaceTeamCard.tsx
        ├── BackupCenterCard.tsx
        ├── TransferBotsCard.tsx
        └── ContentToolsCard.tsx
```

## نحوه افزودن یک ماژول جدید (فقط ۳ قدم)

۱. **سمت سرور:** پوشه `src/modules/<feature>/` بسازید، منطق را در `<feature>.service.ts` و مسیرها را در `<feature>.routes.ts` با قرارداد `PlatformModule` بنویسید و **فقط یک خط** به آرایه `PLATFORM_MODULES` در `src/modules/index.ts` اضافه کنید.
۲. **سمت داده:** برای نگهداری داده ماژول جدید، از `readNamespace("<feature>", default)` و `writeNamespace("<feature>", data)` در `src/core/persistence.ts` استفاده کنید تا با سایر ماژول‌ها تداخل نداشته باشد.
۳. **سمت رابط کاربری:** فایل `src/client/modules/<Feature>Card.tsx` را بسازید و **یک خط** به آرایه `MODULE_TABS` در `src/client/modules/PlatformModulesHub.tsx` اضافه کنید.

## الگوی دستور دادن برای تغییر فقط یک بخش خاص

> «فقط روی ماژول `src/modules/<نام_ماژول>/` و کارت `src/client/modules/<نام_کارت>.tsx` کار کن. هیچ فایل دیگری به جز `src/modules/index.ts` یا `PlatformModulesHub.tsx` (در صورت نیاز) را تغییر نده. پس از تغییر، build و lint را اجرا کن.»
