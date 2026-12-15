# principal-python-engineering-system (نسخه ۶)

## نصب
پوشه‌ی `principal-python-engineering-system` را کامل کپی کنید به یکی از این مسیرها:
- همه‌ی پروژه‌ها: `~/.claude/skills/` (ویندوز: `C:\Users\<نام شما>\.claude\skills\`)
- فقط یک پروژه: `<پوشه‌ی پروژه>/.claude/skills/`

ساختار باید این‌طور باشد: `.../skills/principal-python-engineering-system/SKILL.md` و کنارش پوشه‌ی `references/`.

## چطور کار می‌کند
فقط `SKILL.md` (حدود ۵ کیلوبایت) هنگام فعال‌شدن اسکیل خوانده می‌شود. این فایل جدول مسیریابی دارد و Claude فقط فایل‌های مربوط به همان کار را از `references/` می‌خواند (معمولاً ۲ تا ۵ فایل).

## نمونه‌ی درخواست‌ها
- راه‌اندازی اولیه: «از این اسکیل در سطح ۱ استفاده کن. من در پایتون مبتدی‌ام. پروژه را بررسی کن و قدم‌به‌قدم راه‌اندازی را راهنمایی کن. تا پایان بررسی فایلی را تغییر نده.»
- رفع باگ: «از این اسکیل استفاده کن. این خطا را بازتولید و علت ریشه‌ای را پیدا کن، کوچک‌ترین اصلاح امن را انجام بده، تست رگرسیون بنویس و در صورت نیاز مستندات را به‌روز کن.»
- قابلیت جدید: «معماری فعلی را بررسی کن، برنامه بنویس، پیاده‌سازی و تست کن و README/help را هماهنگ کن.»
- کار بزرگ: «از سطح ۳ استفاده کن؛ حالت‌های لازم را انتخاب کن و تا روشن‌شدن برنامه و ریسک، فایلی تغییر نده.»
- ممیزی مستندات: «اختلاف بین کد، README، help، docs و .env.example را پیدا و اصلاح کن و همه‌ی تغییرات را گزارش بده.»

## استقرار خودکار (CI/CD) با یک فرمت ثابت
صفحه‌ی راهنمای استقرار خودکار و job `deploy` هر پروژه دستی نوشته نمی‌شود؛ از فایل `deploy/cicd.json` همان پروژه ساخته می‌شود تا همه‌ی پروژه‌ها یک فرمت داشته باشند و فقط آدرس‌ها و نام‌های خودِ همان پروژه در آن باشد:
- ساختن: `python .claude/skills/principal-python-engineering-system/assets/deploy-cicd/render.py deploy/cicd.json`
- بررسی: `python .claude/skills/principal-python-engineering-system/assets/deploy-cicd/check.py deploy/cicd.json` (باید `OK` چاپ کند)
- نمونه‌ی مرجع تأییدشده: پوشه‌ی `assets/deploy-cicd/reference/` (صفحه‌ی کامل `page.md`، تنظیمات `cicd.json`، job استقرار `deploy-job.yml` و `review-guide.md`). صفحه‌ی همه‌ی پروژه‌ها باید مثل همین باشد.

نمونه‌ی همه‌ی فیلدها: `assets/deploy-cicd/example-cicd.json`. قانون‌ها: `references/deploy-cicd.md`.

## بکاپ خودکار به ربات گزارش (@ai_gozaresh_bot)
هر رباتی که روی سرور اجرا می‌شود، بکاپ جدای خودش (تنظیمات، کاربران، داده‌ی امکانات؛ رمزها پنهان) را با نام ربات، نام سرور، تاریخ شمسی و ساعت به «ربات هوشمند گزارش و بکاپ» می‌فرستد: هنگام نصب و فعال‌سازی، بعد از هر به‌روزرسانی کد، بعد از هر تغییر داده و دست‌کم روزی یک بار.
- تنظیم هر پروژه: `deploy/backup.json` (نمونه: `assets/report-backup/example-backup.json`)
- ساختن صفحه‌ی راهنما: `python .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py page deploy/backup.json` و بررسی با `... check deploy/backup.json` (باید `OK` چاپ کند)
- روی سرور: یک بار `sudo python3 .../backup.py setup` (توکن و چت) و برای هر ربات `sudo python3 .../backup.py install deploy/backup.json`

قانون‌ها: `references/report-backup.md`.

## اعتبارسنجی بعد از هر ویرایش
`python validate.py`

نگهداری و تاریخچه‌ی نسخه‌ها: `MAINTAINING.md`
