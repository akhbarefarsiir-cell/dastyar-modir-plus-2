# راهنمای مهندسی پروژه — دستیار مدیر پلاس (TypeScript)

> **فناوری رسمی و فعال این مخزن:** `TypeScript · React 19 · Vite · Tailwind CSS v4 · Node.js 22 · Express · Firebase Auth & Firestore`  
> *(کد اجرایی پروژه پایتون نیست؛ برای هر تغییر فقط از ساختار TypeScript و ماژول‌های `src/` پیروی کن.)*

## قواعد اجباری توسعه

1. **قبل از تغییر، بررسی کن:** هیچ فایلی را بدون خواندن محتوای فعلی و وابستگی‌هایش تغییر نده.
2. **حدس نزن و معماری را خودسرانه عوض نکن:** برای تعویض دیتابیس فقط یک آداپتور جدید در `src/core/storage/` اضافه کن.
3. **تغییرات کوچک و محدود:** وقتی درخواست روی یک ماژول خاص است، فقط همان پوشه `src/modules/<نام>/` و کارت `src/client/modules/<Name>Card.tsx` را تغییر بده.
4. **هر فایل جدید ماژولار توضیح فارسی در ابتدای فایل داشته باشد:** شامل نام فایل، خلاصه و مسئولیت دقیق.
5. **مستندات فارسی همگام بمانند:** برای هر ماژول جدید، یک راهنمای کوتاه در `help/modules/<نام>.md` بساز و در `help/modules/README.md` لینک بده.
6. **امنیت پایه:**
   - هیچ توکن یا کلیدی را هاردکد نکن (فقط `process.env` و `.env.example`).
   - کلیدهای حساس ذخیره‌شده را با `src/core/crypto.ts` رمزنگاری کن.
   - URLهای خروجی و پراکسی را با `src/core/network.ts` اعتبارسنجی کن.
   - خطاها را با `any` یا `catch` خالی پنهان نکن.
7. **بررسی اجباری بعد از هر تغییر:**
   - `npm run lint` (`tsc -p tsconfig.json --noEmit`)
   - `npm run build` (`vite build && tsc -p tsconfig.server.json`)
   - بررسی واقعی تست‌ها پیش از ادعای موفق بودن.

## نقاط ورود اصلی
- **سرور:** `src/server.ts` (`/health/live`, `/health/ready`, `/api/modules/*`)
- **ثبت ماژول‌های سرور:** `src/modules/index.ts`
- **انتخاب درایور ذخیره‌سازی:** `src/core/storage/index.ts` (`STORAGE_DRIVER=file|memory`)
- **شروع رابط کاربری:** `src/client/App.tsx`
- **راهنماهای فارسی:** `help/modules/README.md` و `docs/MODULAR_ARCHITECTURE.md`
