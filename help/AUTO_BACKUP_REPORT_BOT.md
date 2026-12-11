# بکاپ خودکار به ربات گزارش و بکاپ (@ai_gozaresh_bot)

این ربات (`dastyar-modir-plus`، مخزن `akhbarefarsiir-cell/dastyar-modir-plus`) از تنظیمات، کاربران و داده‌های امکاناتش یک بکاپ **جدا** می‌سازد و با نام همین ربات، نام سرور، تاریخ شمسی و ساعت به ربات تلگرامیِ «ربات هوشمند گزارش و بکاپ» (@ai_gozaresh_bot) می‌فرستد. همه‌ی ربات‌های این مالک همین روش را دارند؛ روی هر سرور فقط **یک بار** ربات گزارش تنظیم می‌شود و هر ربات با یک دستور به آن وصل می‌شود.

این صفحه از فایل `deploy/backup.json` ساخته شده است (`backup.py page`)؛ آن را دستی ویرایش نکنید.

## چه وقت بکاپ فرستاده می‌شود

| زمان | توضیح |
|---|---|
| نصب و فعال‌سازی | همان لحظه‌ی گام ۳ (دلیل: «نصب و فعال‌سازی روی سرور») |
| به‌روزرسانی کد | بعد از هر `git pull` یا استقرار خودکار، در اولین بررسی بعدی |
| تغییر تنظیمات، کاربران یا داده | هر ۳۰ دقیقه بررسی می‌شود؛ فقط اگر چیزی عوض شده باشد ارسال می‌شود |
| دوره‌ای | اگر چیزی عوض نشده باشد، هر ۲۴ ساعت یک بار |
| دستی | هر وقت بخواهید (بخش «بکاپ دستی») |

## چه چیزهایی در بکاپ هست

| مسیر | محتوا |
|---|---|
| `.env` | تنظیمات سرور (رمز پایگاه داده، SECRET_KEY و توکن‌ها پنهان) |
| پایگاه داده‌ی PostgreSQL (`database.sql`) | کل پایگاه داده: فضاهای کاری، کاربران و نقش‌ها، کانال‌ها و ربات‌های متصل، محتوا و صف انتشار، اشتراک‌ها، عضویت اجباری، تنظیمات پلتفرم و لاگ‌ها (ستون‌های token/secret پنهان) |

رمزها، توکن‌ها، کلیدها و فایل‌های session **داخل بکاپ نیستند**: مقدارشان با `***` جایگزین می‌شود (در `.env`، فایل‌های JSON، `config.py` و ستون‌هایی از پایگاه داده که نامشان token/secret/password/session/key دارد). برای همین بعد از بازیابی، `.env` و توکن‌های فعلیِ سرور را نگه دارید.

همیشه کنار گذاشته می‌شود: `.git`، `venv`، `node_modules`، `__pycache__`.

هر فایل بکاپ یک `manifest.json` دارد: نام ربات، سرور، زمان، commitِ کد، فهرست فایل‌ها با حجم و هش، و هر چیزی که پیدا نشد.

## قانون‌های طلایی

۱. **هر بلوک کد یک دستور است.** هر بلوک را جدا کپی و اجرا کنید و خروجی را با «نتیجه‌ی درست» زیرش مقایسه کنید.

۲. **توکن ربات گزارش را هیچ‌جا جز دستور گام ۲ وارد نکنید**؛ نه در چت، نه در GitHub، نه در `.env` پروژه. فقط در `/etc/ai-gozaresh/report-bot.env` روی سرور (فقط root می‌خواند) ذخیره می‌شود.

۳. فایل‌های بکاپ اطلاعات کاربران را دارند؛ چتِ مقصد را فقط خودتان (یا گروه خصوصیِ مدیران) داشته باشید.

## راه ساده — یک دستور برای همه‌ی ربات‌های این سرور

اگر این دستور را یک بار روی سرور زده باشید، **هیچ گامی از این صفحه لازم نیست**: هر ۱۰ دقیقه ربات‌های سرور (پوشه‌هایی که `deploy/backup.json` دارند، در `/root`، `/opt`، `/srv`، `/home` و `/var/www`) پیدا می‌شوند، هر ربات تازه همان لحظه اولین بکاپش را می‌فرستد، و فهرست ربات‌های پیداشده در تلگرام می‌آید. پیش از آن در تلگرام @ai_gozaresh_bot را باز کنید و **Start** را بزنید.

```bash
cd /home/dastyar/dastyar-modir-plus
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py auto
```
نتیجه‌ی درست: روی سروری که ربات گزارش (ai-gozaresh) نصب است چیزی نمی‌پرسد. روی سرورهای دیگر یک بار توکن و شناسه‌ی چت را می‌پرسد (مثل گام ۲). در پایان `OK: backup-autodiscover.timer active (new bots are found every 10 min)` چاپ می‌شود و در تلگرام پیام «🔎 ربات‌های سرور ...» با فهرست ربات‌ها می‌آید.

اگر این راه را زدید، از اینجا فقط بخش‌های «بکاپ دستی»، «بازیابی» و «جدول خطاها» به کارتان می‌آید. گام‌های زیر روش دستی برای همین یک ربات است.

## گام ۱ — رفتن به پوشه‌ی پروژه

```bash
cd /home/dastyar/dastyar-modir-plus
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود. اگر `No such file or directory` آمد، پروژه را در پوشه‌ی دیگری نصب کرده‌اید؛ همان پوشه را به‌جای این مسیر بگذارید.

```bash
ls .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py
```
نتیجه‌ی درست: یک خط: `.claude/skills/principal-python-engineering-system/assets/report-backup/backup.py`. اگر `No such file` آمد، اول کد را به‌روز کنید ([آپدیت خودکار](AUTO_DEPLOY.md)).

## گام ۲ — اتصال سرور به ربات گزارش (یک بار برای هر سرور)

اگر قبلاً برای ربات دیگری روی **همین سرور** این گام را زده‌اید، دستور زیر فقط می‌گوید `OK: already set up` و می‌توانید سراغ گام ۳ بروید.

پیش از دستور: در تلگرام @ai_gozaresh_bot را باز کنید و **Start** را بزنید (ربات تا وقتی شما Start نزده‌اید نمی‌تواند به شما پیام بدهد). توکن این ربات را از [@BotFather](https://t.me/BotFather) بگیرید: `/mybots` ← `ai_gozaresh_bot` ← **API Token**.

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py setup
```
نتیجه‌ی درست: اول توکن را می‌پرسد (هنگام چسباندن چیزی دیده نمی‌شود؛ Enter بزنید)، بعد شناسه‌ی چت را می‌پرسد: شناسه‌ی عددی خودتان را تایپ کنید (در تلگرام به @userinfobot پیام `/start` بدهید؛ عدد جلوی `Id`). Enter خالی (تشخیص خودکار) فقط وقتی کار می‌کند که ربات گزارش (سرویس ai-gozaresh) روی همین سرور روشن نباشد. در پایان یک خط `OK: saved /etc/ai-gozaresh/report-bot.env (bot @ai_gozaresh_bot, chat ...)` چاپ می‌شود و در تلگرام پیام «✅ سرور ... وصل شد» می‌آید. برای فرستادن به یک گروه یا کانال، ربات را عضو و ادمین آن کنید و به‌جای Enter شناسه‌ی عددیِ آن (با `-100` شروع می‌شود) را بنویسید.

## گام ۳ — فعال کردن بکاپ خودکار همین ربات

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py install deploy/backup.json
```
نتیجه‌ی درست: دو خط: `sent dastyar-modir-plus_..._install.tar.gz (...)` و `OK: backup-dastyar-modir-plus.timer active (every 30 min when something changed)`. همزمان فایل بکاپ با کپشنِ «🗄 بکاپ «دستیار مدیر پلاس»» در تلگرام می‌رسد.

## گام ۴ — بررسی

```bash
systemctl list-timers backup-dastyar-modir-plus.timer --no-pager
```
نتیجه‌ی درست: یک ردیف با نام `backup-dastyar-modir-plus.timer` و زمان اجرای بعدی (ستون `NEXT`). اگر `0 timers listed` آمد، گام ۳ را دوباره بزنید.

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py status deploy/backup.json
```
نتیجه‌ی درست: یک خط: `last backup <زمان> reason install file ... (...)`.


## روشن و خاموش کردن از داخل ربات (تیک بکاپ)

بعد از گام ۳ لازم نیست دوباره سراغ سرور بیایید: در خود ربات به **🛡 ورود به پنل مدیریت پلتفرم (یا دستور /admin) ← 🗄 بکاپ و گزارش (فقط سوپرادمین)** بروید.

| گزینه | کار |
|---|---|
| ✅ بکاپ و گزارش به @ai_gozaresh_bot روشن | بکاپ‌ها طبق جدول بالا فرستاده می‌شوند (پیش‌فرض) |
| ⬜ خاموش | تا وقتی دوباره تیک نزنید هیچ بکاپی فرستاده نمی‌شود |
| 📤 ارسال بکاپ همین حالا | چند ثانیه بعد یک بکاپ با دلیل «درخواست از پنل ربات» می‌رسد |

همان صفحه زمان و نتیجه‌ی آخرین بکاپ را نشان می‌دهد. اگر نوشت «سرور هنوز به ربات گزارش وصل نشده»، گام ۲ و ۳ همین صفحه را انجام دهید؛ تیکِ ربات به‌تنهایی بدون این دو گام چیزی نمی‌فرستد.
## بکاپ دستی

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py send deploy/backup.json --force --reason manual
```
نتیجه‌ی درست: یک خط `sent dastyar-modir-plus_..._manual.tar.gz (...)` و فایل در تلگرام می‌رسد.

برای دیدنِ محتوای بکاپ بدون فرستادن:

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py dry-run deploy/backup.json
```
نتیجه‌ی درست: فهرست فایل‌ها، متن کپشن و در پایان یک خط `dry-run OK: ... nothing sent`.

## بازیابی از یک بکاپ

فایل را از تلگرام دانلود کنید و با `scp` یا برنامه‌ی WinSCP در پوشه‌ی پروژه روی سرور بگذارید. اگر فایل چند تکه (`.part01`، `.part02`، ...) است، دستورِ کپشن (`cat ...`) را اول بزنید. اگر فایل با `.enc` تمام می‌شود، اول رمزگشایی کنید (بخش رمزگذاری). سپس:

```bash
tar -xzf <نام-فایل>.tar.gz
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود و پوشه‌ای به نام `dastyar-modir-plus_<تاریخ>` ساخته می‌شود.

```bash
cd dastyar-modir-plus_<تاریخ>
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

ربات را متوقف کنید ([رفع اشکال رایج](TROUBLESHOOTING.md))، فایل‌های داخل پوشه‌ی `files/` را به همان مسیر در پوشه‌ی پروژه برگردانید (`files/data/x.db` ← `/home/dastyar/dastyar-modir-plus/data/x.db`) و ربات را دوباره روشن کنید. فایل `.env` بکاپ را روی `.env` سرور کپی **نکنید** (رمزهایش `***` است)؛ فقط مقدارهای غیرمحرمانه را از آن بردارید.

برای پایگاه داده، روی یک پایگاه داده‌ی **خالی** (نصب بدون Docker):

```bash
sudo -u postgres psql dastyar < files/database.sql
```
نتیجه‌ی درست: چند خط `SET`، `CREATE TABLE` و `COPY` چاپ می‌شود و خطای `ERROR` نمی‌آید.

همان کار برای نصب با Docker:

```bash
sudo docker compose -f /home/dastyar/dastyar-modir-plus/docker-compose.yml exec -T postgres psql -U dastyar dastyar < files/database.sql
```
نتیجه‌ی درست: چند خط `SET`، `CREATE TABLE` و `COPY` چاپ می‌شود و خطای `ERROR` نمی‌آید.

ستون‌های محرمانه (نامشان token/secret/password/...) در این فایل `***` هستند؛ اگر روی پایگاه داده‌ی تازه بازیابی می‌کنید، آن مقدارها را دوباره از پنل ربات وارد کنید.

روش کامل بکاپ و بازیابیِ دستی: [بکاپ و بازیابی](BACKUP_RESTORE.md).

## رمزگذاری فایل بکاپ (اختیاری، توصیه‌شده)

اگر یک خط `REPORT_BACKUP_PASSPHRASE=<یک-رمز-طولانی>` به `/etc/ai-gozaresh/report-bot.env` اضافه کنید، همه‌ی بکاپ‌های این سرور با AES-256 (`openssl`) رمزگذاری و با پسوند `.enc` فرستاده می‌شوند. رمز را جای دیگری (نه تلگرام) نگه دارید؛ بدون آن بکاپ قابل باز شدن نیست.

```bash
sudo nano /etc/ai-gozaresh/report-bot.env
```
نتیجه‌ی درست: ویرایشگر باز می‌شود؛ خط را در انتها اضافه کنید، `Ctrl+O`، Enter و `Ctrl+X` بزنید.

رمزگشایی یک فایل:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <نام-فایل>.tar.gz.enc -out <نام-فایل>.tar.gz
```
نتیجه‌ی درست: رمز را می‌پرسد؛ بعد از آن هیچ چیزی چاپ نمی‌شود و فایل `.tar.gz` ساخته می‌شود.

## خاموش کردن بکاپ خودکار این ربات

```bash
sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py remove deploy/backup.json
```
نتیجه‌ی درست: یک خط `OK: backup-dastyar-modir-plus removed; local copies stay in /var/lib/ai-gozaresh/dastyar-modir-plus`.

## جدول خطاها

| پیام یا علامت | علت | راه‌حل |
|---|---|---|
| `report bot is not set up on this server` | گام ۲ روی این سرور انجام نشده | گام ۲ |
| `Telegram getMe failed: 401` | توکن اشتباه یا باطل شده | `sudo python3 .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py setup --reset` با توکن درست از BotFather |
| `chat not found` یا `bot was blocked by the user` | @ai_gozaresh_bot را Start نزده‌اید یا بلاکش کرده‌اید، یا شناسه‌ی چت اشتباه است | ربات را Start کنید و `setup --reset` |
| `network error reaching https://api.telegram.org` | سرور به تلگرام دسترسی ندارد | اگر سرور پروکسی دارد، `HTTPS_PROXY=...` یا آدرس Bot API دیگری را با خط `REPORT_TELEGRAM_API=https://...` در `/etc/ai-gozaresh/report-bot.env` بگذارید |
| `backup not sent ... kept locally` | ارسال نشد | فایل در `/var/lib/ai-gozaresh/dastyar-modir-plus/` مانده؛ بررسیِ بعدی دوباره می‌فرستد |
| `pg_dump failed` | پایگاه داده در دسترس نیست | ربات و پایگاه داده را روشن کنید ([رفع اشکال رایج](TROUBLESHOOTING.md)) |
| `ℹ️ پیدا نشد` در کپشن | آن فایل هنوز ساخته نشده (ربات هنوز اجرا نشده) | ربات را یک بار اجرا کنید؛ بکاپ بعدی آن را دارد |
| `run it with sudo` | دستور بدون `sudo` زده شده | همان دستور با `sudo` |
| در پیام «🔎 ربات‌های سرور» جلوی یک پوشه «deploy/backup.json ندارد» | مخزن آن ربات هنوز تنظیم بکاپ ندارد | از Claude در مخزن همان ربات بخواهید `deploy/backup.json` را بسازد؛ بعد از `git pull` در ده دقیقه‌ی بعد خودکار وصل می‌شود |
| بعد از `remove` ربات دوباره وصل نمی‌شود | `remove` آن ربات را از پیدا کردن خودکار هم کنار می‌گذارد | گام ۳ (`install`) را بزنید |
| `0 timers listed` | تایمر فعال نیست | گام ۳ |
| `Another program may be reading this bot` هنگام setup | سرویس ai-gozaresh روی همین سرور پیام‌های همان ربات را می‌خواند؛ تشخیص خودکار شناسه کار نمی‌کند | setup را دوباره بزنید و به‌جای Enter شناسه‌ی عددی را تایپ کنید (از @userinfobot) |
| `unknown url type` هنگام setup | `backup.py` قدیمی (پیش از 1.0.1) | کد را به‌روز کنید (`git pull`) و setup را دوباره بزنید؛ اگر توکن در خروجی چاپ شد، در @BotFather با `/revoke` عوضش کنید |
| `WARNING: ... UNIQUE constraint failed` و پایگاه داده در بکاپ نیست | `backup.py` قدیمی (پیش از 1.0.1) ستون‌هایی مثل `badge_key` را رمز حساب می‌کرد | کد را به‌روز کنید (`git pull`) و «بکاپ دستی» را بزنید |
| فایل بزرگ‌تر از ۴۵ مگابایت | محدودیت تلگرام برای ربات‌ها | خودکار چند تکه می‌شود؛ پوشه‌های حجیم را در `exclude` فایل `deploy/backup.json` بگذارید |
