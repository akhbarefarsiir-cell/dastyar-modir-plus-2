# استقرار خودکار از GitHub (CI/CD)

بعد از راه‌اندازیِ این صفحه، هر بار که تغییری به برنچِ `main` مخزنِ `akhbarefarsiir-cell/domestic-messenger-transfer-bot` پوش شود، خودِ GitHub (روش ۱) یا خودِ سرور (روش ۲) آخرین کد را می‌گیرد و ربات را ری‌استارت می‌کند؛ دیگر لازم نیست دستی روی سرور `git pull` بزنید ([۰۷ — به‌روزرسانی](07-بروزرسانی-ربات.md) همان کار دستی است).

این صفحه طبق دستورالعمل ثابتِ استقرار خودکارِ همه‌ی پروژه‌ها نوشته شده و همه‌ی خطاهایی که در راه‌اندازی‌های واقعی پیش آمد در آن رفع شده است. **گام‌ها را به همین ترتیب** بزنید و تا یک دستور «نتیجه‌ی درست» را نداده، سراغ دستور بعد نروید.

## مسیر کامل در یک نگاه

| ترتیب | کار | کجا | بخش |
|---|---|---|---|
| ۱ | رفتن به پوشه‌ی پروژه و بررسی برنچ | سرور | گام ۱ |
| ۲ | Deploy Key و alias اختصاصی (سرور بتواند کد را از GitHub بگیرد) | سرور + GitHub ← Deploy keys | گام ۲ |
| ۳ | ساختن اسکریپت استقرار | سرور | گام ۳ |
| ۴ | اجازه‌ی sudo فقط برای دستورهای همین پروژه | سرور | گام ۴ |
| ۵ | دو بار اجرای دستی | سرور | گام ۵ |
| ۶ | کلید ورود GitHub به سرور و پنج Secret | سرور + GitHub ← Secrets | روش ۱ (یا تایمر: روش ۲) |
| ۷ | آزمایش با Run workflow و تأیید نهایی | GitHub ← Actions + سرور | روش ۱ ← «ث» و «تأیید نهایی» |

## قانون‌های طلایی

۱. **هر بلوک کد یک دستور است.** هر بلوک را جدا کپی کنید، Enter بزنید و خروجی را با «نتیجه‌ی درست» زیرش مقایسه کنید. چند بلوک را با هم کپی نکنید. (تنها استثنا بلوک‌هایی است که با `<<'EOF'` یک فایل می‌سازند؛ آن‌ها را کامل، از خط اول تا `EOF`، کپی کنید.)

۲. **از خروجی فقط همان یک خط را کپی کنید.** دستورهایی که مقدار برای GitHub می‌دهند دقیقاً یک خط چاپ می‌کنند؛ از اولین حرف تا آخرین حرفِ همان خط را کپی کنید، نه خطِ `root@...:~#` و نه خودِ دستور.

۳. **هیچ متن فارسی یا توضیحی روی خط کد ننویسید** و کد را عیناً کپی کنید (خطای `cd: too many arguments` از همین می‌آید).

۴. **کلید خصوصی را هیچ‌جا جز Secret در GitHub نچسبانید**؛ نه در چت، نه در Issue. اگر جایی فرستادید، آن کلید را دور بیندازید و کلید تازه بسازید.

۵. **همه‌ی نام‌ها مخصوص همین پروژه است** (جدول پایین). روی سرور پروژه‌های دیگر هم هست؛ به `Host github.com` عمومی، کلیدها و اسکریپت‌های آن‌ها دست نزنید.

۶. Secretها در **Repository secrets** ساخته می‌شوند، نه تب Variables و نه Environment.

۷. همه‌ی دستورها روی سرور با **همان کاربری** زده می‌شوند که صاحبِ پوشه‌ی پروژه است. وسط کار کاربر را عوض نکنید (`sudo -i`، `su`). اگر با `root` کار می‌کنید، `~` یعنی `/root`.

## نام‌های مخصوص همین پروژه

روی یک سرور معمولاً چند پروژه کنار هم است. اگر دو پروژه یک نامِ مشترک داشته باشند (مثلاً `Host github.com` در `~/.ssh/config` یا یک `deploy.sh` عمومی)، دومی اولی را خراب می‌کند. برای همین همه‌ی نام‌های این صفحه فقط مالِ همین پروژه است:

| چیز | نامِ مخصوص همین پروژه |
|---|---|
| مخزن GitHub | `akhbarefarsiir-cell/domestic-messenger-transfer-bot`، برنچ `main` |
| پوشه‌ی پروژه روی سرور | `/opt/domestic-messenger-transfer-bot` (خروجیِ `pwd` در گام ۱) |
| alias اتصال SSH به GitHub | `github.com-domestic-transfer-bot` |
| آدرس remote درست | `git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git` |
| Deploy Key روی سرور (گرفتن کد) | `~/.ssh/domestic_transfer_bot_deploy` |
| کلید ورود GitHub Actions به سرور | `~/.ssh/gha_domestic_transfer_bot` |
| اسکریپت استقرار | `~/bin/deploy-domestic-transfer-bot.sh` |
| لاگ کاملِ هر استقرار | `~/deploy-domestic-transfer-bot.log` |
| فایل اجازه‌ی sudo | `/etc/sudoers.d/deploy-domestic-transfer-bot` |
| سرویس و تایمر استقرار (روش ۲) | `deploy-domestic-transfer-bot.service` و `deploy-domestic-transfer-bot.timer` |
| workflow در GitHub | `.github/workflows/tests.yml` ← job `deploy` |

## پیش‌نیازها

- ربات یک بار به‌صورت دستی نصب شده و کار می‌کند ([۰۴ — نصب بدون Docker](04-نصب-بدون-داکر-سرور-لینوکسی.md)).
- پروژه با `git clone` روی سرور آمده است (نه ZIP). روش توکن و ZIP برای استقرار خودکار مناسب نیست؛ گام ۲ همین صفحه remote را به روش درست می‌برد.
- برنچ استقرار `main` است؛ فقط پوش به همین برنچ مستقر می‌شود.

## کدام روش؟

| | روش ۱ — GitHub Actions + SSH (پیشنهادی) | روش ۲ — تایمر روی خودِ سرور |
|---|---|---|
| چه کسی شروع می‌کند | GitHub، بلافاصله بعد از پوش | سرور، هر ۲ دقیقه یک بار GitHub را نگاه می‌کند |
| فقط بعد از سبز شدن تست‌ها؟ | **بله** (job `deploy` بعد از تست‌ها) | **نه**؛ هر چه روی برنچ باشد مستقر می‌شود |
| کلید ورود به سرور در GitHub | لازم است (فقط اجازه‌ی اجرای همین اسکریپت را دارد) | لازم نیست |
| وقتی پورت SSH سرور از اینترنت بسته است | کار نمی‌کند | کار می‌کند |
| گزارش | تب Actions در GitHub + `~/deploy-domestic-transfer-bot.log` | `journalctl` + `~/deploy-domestic-transfer-bot.log` |

فقط **یکی** را راه بیندازید. گام‌های ۱ تا ۵ برای هر دو روش مشترک است.

## گام ۱ — رفتن به پوشه‌ی پروژه

```bash
cd /opt/domestic-messenger-transfer-bot
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود. اگر `No such file or directory` دید، پروژه جای دیگری است؛ با `ls -d /opt/*/ ~/*/` پیدایش کنید و در همه‌ی دستورهای این صفحه همان مسیر را به‌جای `/opt/domestic-messenger-transfer-bot` بنویسید.

```bash
pwd
```
نتیجه‌ی درست: یک خط: `/opt/domestic-messenger-transfer-bot`

```bash
git rev-parse --abbrev-ref HEAD
```
نتیجه‌ی درست: یک خط: `main`. اگر چیز دیگری بود (مثلاً برنچ قدیمی)، فعلاً کاری نکنید و ادامه دهید؛ سرور تا گام ۲ کامل نشود نمی‌تواند برنچ `main` را از GitHub بگیرد و برنچ در ۲-۱۱ عوض می‌شود.

**تا آخرِ گام ۴ در همین پوشه بمانید** (دستورهای گام ۲ تا ۴ مسیر را از همین‌جا برمی‌دارند).

## گام ۲ — Deploy Key و alias اختصاصی

**این گام اجباری است و باید قبل از همه‌چیز انجام شود.** اسکریپت استقرار کد را با `git fetch` از GitHub می‌گیرد؛ پس اول باید خودِ سرور بتواند **بدون رمز** و با کلیدِ مخصوص همین پروژه به همین مخزن وصل شود. اگر این گام جا بیفتد، هم دستی و هم در GitHub Actions خطای `Permission denied (publickey)` یا `exit code 128` می‌گیرید.

**۲-۱. شاید از قبل درست باشد؛ اول این دو را بزنید:**
```bash
git remote get-url origin
```
نتیجه‌ی درست: یک خط: `git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git`

```bash
ssh -T git@github.com-domestic-transfer-bot
```
نتیجه‌ی درست: `Hi akhbarefarsiir-cell/domestic-messenger-transfer-bot! You've successfully authenticated, but GitHub does not provide shell access.` (کلمه‌ی `shell access` خطا نیست؛ یعنی موفق).

اگر **هر دو** درست بود، مستقیم به ۲-۱۰ بروید. وگرنه ۲-۲ تا ۲-۱۱ را به ترتیب بزنید.

**۲-۲. پوشه‌ی کلیدها:**
```bash
mkdir -p ~/.ssh
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
chmod 700 ~/.ssh
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۲-۳. ساخت کلید مخصوص گرفتن کد** (اگر پرسید `Overwrite (y/n)?` یعنی کلید از قبل هست: `n` بزنید و به ۲-۴ بروید):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/domestic_transfer_bot_deploy -N "" -C domestic-transfer-bot-deploy
```
نتیجه‌ی درست: چند خط که با `Your identification has been saved in` شروع می‌شود و یک شکلِ مربعیِ `+--[ED25519 256]--+`.

**۲-۴. نمایش کلید عمومی** (این کلید عمومی است و دیدنش بی‌خطر است):
```bash
cat ~/.ssh/domestic_transfer_bot_deploy.pub
```
نتیجه‌ی درست: یک خط که با `ssh-ed25519 AAAA` شروع و با `domestic-transfer-bot-deploy` تمام می‌شود. **همین یک خط** را از اول تا آخر کپی کنید.

**۲-۵. ثبت در GitHub:** این صفحه را باز کنید: https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/keys/new

- Title: `domestic-transfer-bot server`
- Key: همان یک خطِ ۲-۴
- **Allow write access را تیک نزنید**
- دکمه‌ی **Add key**

نتیجه‌ی درست: کلید در فهرست https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/keys دیده می‌شود. اگر GitHub گفت `Key is already in use`، این کلید قبلاً به مخزن دیگری داده شده؛ کلید را پاک کنید (`rm ~/.ssh/domestic_transfer_bot_deploy ~/.ssh/domestic_transfer_bot_deploy.pub`) و از ۲-۳ دوباره بزنید.

**۲-۶. alias اختصاصی از قبل هست یا نه:**
```bash
grep -c '^Host github.com-domestic-transfer-bot$' ~/.ssh/config
```
نتیجه‌ی درست: اگر `1` بود alias هست؛ ۲-۷ را نزنید و به ۲-۸ بروید. اگر `0` یا `No such file or directory` بود، ۲-۷ را بزنید. اگر `2` یا بیشتر بود، با `nano ~/.ssh/config` بلوک‌های تکراری را پاک کنید تا یکی بماند.

**۲-۷.** فقط اگر ۲-۶ صفر بود:
```bash
printf '\nHost github.com-domestic-transfer-bot\n    HostName github.com\n    User git\n    IdentityFile ~/.ssh/domestic_transfer_bot_deploy\n    IdentitiesOnly yes\n' >> ~/.ssh/config
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
chmod 600 ~/.ssh/config
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۲-۸. آزمایش اتصال** (بار اول می‌پرسد `Are you sure you want to continue connecting (yes/no/[fingerprint])?`؛ کامل `yes` تایپ کنید و Enter):
```bash
ssh -T git@github.com-domestic-transfer-bot
```
نتیجه‌ی درست: `Hi akhbarefarsiir-cell/domestic-messenger-transfer-bot! You've successfully authenticated, but GitHub does not provide shell access.` اگر `Permission denied (publickey)` دید، کلید در ۲-۵ در **همین** مخزن ثبت نشده یا ناقص کپی شده؛ ۲-۴ و ۲-۵ را دوباره انجام دهید. تا این دستور «Hi ...» نگفته، جلو نروید.

**۲-۹. بردن remote به alias:**
```bash
git remote set-url origin git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
git remote get-url origin
```
نتیجه‌ی درست: یک خط: `git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git`

**۲-۱۰. گرفتن کد با alias:**
```bash
git fetch origin main
```
نتیجه‌ی درست: بدون `fatal` یا `Permission denied` تمام می‌شود (ممکن است چیزی چاپ نکند یا یک خط `From github.com-domestic-transfer-bot:...` بدهد).

**۲-۱۱. رفتن به برنچ `main`:**
```bash
git checkout main
```
نتیجه‌ی درست: `Already on 'main'`، یا `Switched to branch 'main'` (اگر برنچ قدیمی بود). اگر `would be overwritten` گفت، فایلی روی سرور دستی ویرایش شده؛ با `git status` ببینید و بایستید.

```bash
git rev-parse --abbrev-ref HEAD
```
نتیجه‌ی درست: یک خط: `main`

اگر قبلاً پروژه را با آدرس عمومی `git@github.com:` کلون کرده‌اید و بلوک قدیمی `Host github.com` دارید، فقط وقتی پاکش کنید که هیچ پروژه‌ی دیگری از آن استفاده نکند ([۰۱](01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md)).

## گام ۳ — ساختن اسکریپت استقرار

اسکریپت `~/bin/deploy-domestic-transfer-bot.sh` تنها چیزی است که GitHub (یا تایمر) اجرا می‌کند. محافظ‌های آن: فقط وقتی remote دقیقاً `git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git` باشد کار می‌کند؛ فقط روی برنچ `main`؛ اگر فایلی روی سرور دستی ویرایش شده باشد pull نمی‌کند؛ فقط fast-forward می‌کند (هیچ‌وقت چیزی را پاک یا بازنویسی نمی‌کند)؛ دو استقرار هم‌زمان را پشت سر هم می‌گذارد؛ اگر نصب نیمه‌کاره شکست بخورد دفعه‌ی بعد دوباره امتحان می‌کند؛ و همه‌ی خروجیِ طولانی را در `~/deploy-domestic-transfer-bot.log` می‌نویسد تا اتصال SSH گیر نکند (فقط خلاصه برمی‌گردد).

**۳-۱.**
```bash
mkdir -p ~/bin
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۳-۲.** از نمونه‌های پایین **فقط یکی** را، **عیناً** (از `cat` تا `EOF`) کپی کنید و در ترمینال سرور بچسبانید. رشته‌ی `/path/to/...` را خودتان عوض **نکنید**؛ ۳-۳ آن را خودکار با خروجیِ `pwd` گام ۱ جایگزین می‌کند.

### نمونه‌ی الف — نصب بدون Docker (`install.sh` + systemd)

اگر ربات را با `install.sh` نصب کرده‌اید (سرویس `domestic-transfer-bot` در systemd). بعد از گرفتن کد، همان `install.sh` را اجرا می‌کند: کتابخانه‌های جدید را نصب و سرویس را ری‌استارت می‌کند.

```bash
cat > ~/bin/deploy-domestic-transfer-bot.sh <<'EOF'
#!/usr/bin/env bash
PROJECT_DIR="/path/to/domestic-messenger-transfer-bot"
EXPECTED_REMOTE="git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git"
BRANCH="main"
LOG="$HOME/deploy-domestic-transfer-bot.log"
export PATH="$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

if [ -f "$LOG" ] && [ "$(wc -c <"$LOG")" -gt 1000000 ]; then mv "$LOG" "$LOG.1"; fi
exec 3>&1 4>&2
touch "$LOG"
FIRST_LINE="$(( $(wc -l <"$LOG") + 1 ))"
exec >>"$LOG" 2>&1 </dev/null
echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) deploy-domestic-transfer-bot start"

(
    set -euo pipefail
    cd "$PROJECT_DIR"
    exec 9>"$PROJECT_DIR/.git/deploy-domestic-transfer-bot.lock"
    if ! flock -w 900 9; then
        echo "ERROR: another deploy of domestic-transfer-bot is still running"
        exit 1
    fi
    REMOTE_URL="$(git remote get-url origin)"
    case "$REMOTE_URL" in
        "$EXPECTED_REMOTE") ;;
        *) echo "ERROR: origin is '$REMOTE_URL' but domestic-transfer-bot expects '$EXPECTED_REMOTE'; deploy stopped"; exit 1 ;;
    esac
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then
        echo "ERROR: checked-out branch is '$CURRENT_BRANCH', expected '$BRANCH'; deploy stopped"
        exit 1
    fi
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
        echo "ERROR: tracked files were changed on the server (see git status in $PROJECT_DIR); deploy stopped"
        exit 1
    fi
    git fetch --quiet origin "$BRANCH"
    NEW_COMMIT="$(git rev-parse "origin/$BRANCH")"
    MARKER="$PROJECT_DIR/.git/deployed-domestic-transfer-bot"
    LAST_DEPLOYED="$(cat "$MARKER" 2>/dev/null || true)"
    if [ "$(git rev-parse HEAD)" = "$NEW_COMMIT" ] && [ "$LAST_DEPLOYED" = "$NEW_COMMIT" ]; then
        echo "domestic-transfer-bot is already at $NEW_COMMIT; nothing to deploy"
        exit 0
    fi
    git merge --ff-only --quiet "origin/$BRANCH"
    sudo -n "$PROJECT_DIR"/install.sh 9>&-
    sleep 5
    for UNIT in domestic-transfer-bot; do
        if ! systemctl is-active --quiet "$UNIT"; then
            echo "ERROR: service $UNIT is not active after deploy of domestic-transfer-bot; see: sudo journalctl -u $UNIT -n 50"
            exit 1
        fi
    done
    PORT="$(grep -s '^API_PORT=' "$PROJECT_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d '"[:space:]' || true)"
    PORT="${PORT:-8080}"
    HEALTHY=""
    for _ in $(seq 1 24); do
        if curl -fsS "http://127.0.0.1:$PORT/api/v1/health" >/dev/null 2>&1; then HEALTHY=1; break; fi
        sleep 5
    done
    if [ -z "$HEALTHY" ]; then
        echo "ERROR: domestic-transfer-bot health check failed on http://127.0.0.1:$PORT/api/v1/health"
        exit 1
    fi
    echo "$NEW_COMMIT" > "$MARKER"
    echo "domestic-transfer-bot deployed $NEW_COMMIT"
) 3>&- 4>&-
CODE=$?
if [ "$CODE" -eq 0 ]; then
    tail -n 1 "$LOG" >&3
else
    echo "ERROR: deploy of domestic-transfer-bot failed (exit $CODE); last lines of $LOG:" >&3
    tail -n +"$FIRST_LINE" "$LOG" | tail -n 30 >&3
fi
exit "$CODE"
EOF
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

### نمونه‌ی ب — نصب با Docker

اگر ربات را با `docker compose` نصب کرده‌اید. بعد از گرفتن کد کانتینر را دوباره می‌سازد و تا ۲ دقیقه منتظر پاسخ سالم از `/api/v1/health` می‌ماند (پورت را خودش از `API_PORT` در `.env` می‌خواند).

```bash
cat > ~/bin/deploy-domestic-transfer-bot.sh <<'EOF'
#!/usr/bin/env bash
PROJECT_DIR="/path/to/domestic-messenger-transfer-bot"
EXPECTED_REMOTE="git@github.com-domestic-transfer-bot:akhbarefarsiir-cell/domestic-messenger-transfer-bot.git"
BRANCH="main"
LOG="$HOME/deploy-domestic-transfer-bot.log"
export PATH="$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

if [ -f "$LOG" ] && [ "$(wc -c <"$LOG")" -gt 1000000 ]; then mv "$LOG" "$LOG.1"; fi
exec 3>&1 4>&2
touch "$LOG"
FIRST_LINE="$(( $(wc -l <"$LOG") + 1 ))"
exec >>"$LOG" 2>&1 </dev/null
echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) deploy-domestic-transfer-bot start"

(
    set -euo pipefail
    cd "$PROJECT_DIR"
    exec 9>"$PROJECT_DIR/.git/deploy-domestic-transfer-bot.lock"
    if ! flock -w 900 9; then
        echo "ERROR: another deploy of domestic-transfer-bot is still running"
        exit 1
    fi
    REMOTE_URL="$(git remote get-url origin)"
    case "$REMOTE_URL" in
        "$EXPECTED_REMOTE") ;;
        *) echo "ERROR: origin is '$REMOTE_URL' but domestic-transfer-bot expects '$EXPECTED_REMOTE'; deploy stopped"; exit 1 ;;
    esac
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then
        echo "ERROR: checked-out branch is '$CURRENT_BRANCH', expected '$BRANCH'; deploy stopped"
        exit 1
    fi
    if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
        echo "ERROR: tracked files were changed on the server (see git status in $PROJECT_DIR); deploy stopped"
        exit 1
    fi
    git fetch --quiet origin "$BRANCH"
    NEW_COMMIT="$(git rev-parse "origin/$BRANCH")"
    MARKER="$PROJECT_DIR/.git/deployed-domestic-transfer-bot"
    LAST_DEPLOYED="$(cat "$MARKER" 2>/dev/null || true)"
    if [ "$(git rev-parse HEAD)" = "$NEW_COMMIT" ] && [ "$LAST_DEPLOYED" = "$NEW_COMMIT" ]; then
        echo "domestic-transfer-bot is already at $NEW_COMMIT; nothing to deploy"
        exit 0
    fi
    git merge --ff-only --quiet "origin/$BRANCH"
    sudo -n docker compose -f "$PROJECT_DIR"/docker-compose.yml up -d --build 9>&-
    PORT="$(grep -s '^API_PORT=' "$PROJECT_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d '"[:space:]' || true)"
    PORT="${PORT:-8080}"
    HEALTHY=""
    for _ in $(seq 1 24); do
        if curl -fsS "http://127.0.0.1:$PORT/api/v1/health" >/dev/null 2>&1; then HEALTHY=1; break; fi
        sleep 5
    done
    if [ -z "$HEALTHY" ]; then
        echo "ERROR: domestic-transfer-bot health check failed on http://127.0.0.1:$PORT/api/v1/health"
        exit 1
    fi
    echo "$NEW_COMMIT" > "$MARKER"
    echo "domestic-transfer-bot deployed $NEW_COMMIT"
) 3>&- 4>&-
CODE=$?
if [ "$CODE" -eq 0 ]; then
    tail -n 1 "$LOG" >&3
else
    echo "ERROR: deploy of domestic-transfer-bot failed (exit $CODE); last lines of $LOG:" >&3
    tail -n +"$FIRST_LINE" "$LOG" | tail -n 30 >&3
fi
exit "$CODE"
EOF
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۳-۳. گذاشتن مسیر واقعی و اجازه‌ی اجرا** (هنوز در پوشه‌ی پروژه هستید):
```bash
sed -i "s#/path/to/domestic-messenger-transfer-bot#$PWD#" ~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
chmod 700 ~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
bash -n ~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود. اگر `syntax error` دید، فایل را با `rm ~/bin/deploy-domestic-transfer-bot.sh` پاک کنید و ۳-۲ را عیناً از اول کپی کنید.

```bash
grep '^PROJECT_DIR=' ~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: یک خط: `PROJECT_DIR="/opt/domestic-messenger-transfer-bot"` (همان خروجیِ `pwd`). اگر هنوز `/path/to/` بود، ۳-۳ را از اول بزنید.

## گام ۴ — اجازه‌ی sudo فقط برای دستورهای همین پروژه

GitHub و تایمر نمی‌توانند رمز تایپ کنند؛ پس اسکریپت برای ری‌استارت به `sudo` بدون رمز نیاز دارد. این اجازه فقط برای **چند دستورِ دقیقِ همین پروژه** داده می‌شود، نه برای همه‌ی دستورها. (با `root` هم این گام را بزنید؛ ضرری ندارد.) هنوز در پوشه‌ی پروژه بمانید.

**۴-۱.** فقط **یکی** از این‌ها را بزنید، همانی که با نمونه‌ی گام ۳ یکی است:
اگر نمونه‌ی **الف** (نصب بدون Docker (`install.sh` + systemd)) را ساختید:
```bash
echo "$(whoami) ALL=(root) NOPASSWD: $PWD/install.sh" | sudo tee /etc/sudoers.d/deploy-domestic-transfer-bot >/dev/null
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

اگر نمونه‌ی **ب** (نصب با Docker) را ساختید:
```bash
echo "$(whoami) ALL=(root) NOPASSWD: $(command -v docker) compose -f $PWD/docker-compose.yml up -d --build" | sudo tee /etc/sudoers.d/deploy-domestic-transfer-bot >/dev/null
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۴-۲.**
```bash
sudo chmod 440 /etc/sudoers.d/deploy-domestic-transfer-bot
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۴-۳.**
```bash
sudo visudo -cf /etc/sudoers.d/deploy-domestic-transfer-bot
```
نتیجه‌ی درست: یک خط: `/etc/sudoers.d/deploy-domestic-transfer-bot: parsed OK`. اگر چیز دیگری دید، فوراً فایل را پاک کنید (`sudo rm /etc/sudoers.d/deploy-domestic-transfer-bot`) و ۴-۱ را دوباره بزنید.

## گام ۵ — دو بار اجرای دستی

این اسکریپت تا آخر کار **هیچ چیزی روی صفحه چاپ نمی‌کند** (همه را در فایل لاگ می‌نویسد) و ساختن و روشن کردن ممکن است چند دقیقه طول بکشد؛ شبیه گیر کردن است ولی گیر نکرده. **Ctrl+C نزنید** (وگرنه `exit 130` می‌گیرید). برای دیدن پیشرفت، در یک پنجره‌ی SSH دیگر `tail -f ~/deploy-domestic-transfer-bot.log` بزنید.

```bash
~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: یک خط: `domestic-transfer-bot deployed <شناسه‌ی commit>`. ربات یک بار ری‌استارت می‌شود. اگر خطی با `ERROR:` دید، همان خط را در جدول خطاها پیدا کنید.

همین دستور را **یک بار دیگر** بزنید:
```bash
~/bin/deploy-domestic-transfer-bot.sh
```
نتیجه‌ی درست: یک خط: `domestic-transfer-bot is already at <شناسه>; nothing to deploy`

خروجیِ کامل (نصب کتابخانه‌ها، ساخت کانتینر و...) در `~/deploy-domestic-transfer-bot.log` است: `tail -n 50 ~/deploy-domestic-transfer-bot.log`. **تا این گام بی‌خطا نشده، سراغ روش ۱ یا ۲ نروید**: GitHub Actions دقیقاً همین اسکریپت را اجرا می‌کند و همین خطاها را آن‌جا هم می‌گیرید.

## روش ۱ — GitHub Actions + SSH (پیشنهادی)

job `deploy` در `.github/workflows/tests.yml` همین مخزن هست و تا وقتی Secretهای `DEPLOY_*` را (بخش «ت») نسازید فقط یک هشدار زرد `auto-deploy is not configured` می‌دهد و کاری نمی‌کند. وقتی ساختید: بعد از هر پوش به `main`، اول تست‌ها اجرا می‌شوند و **فقط اگر سبز شدند** GitHub با SSH به سرور وصل می‌شود و اسکریپت گام ۳ را اجرا می‌کند. قبل از وصل شدن، خودِ Secretها هم بررسی می‌شوند و اگر یکی شکلِ اشتباه داشت، پیامِ دقیق می‌گوید کدام را درست کنید.

این کلید با کلید گام ۲ **فرق دارد**: کلید گام ۲ برای این است که سرور از GitHub کد بگیرد؛ کلید این بخش برای این است که GitHub وارد سرور شود.

**الف) ساخت کلید ورود GitHub به سرور** (روی سرور، با همان کاربر):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/gha_domestic_transfer_bot -N "" -C gha-domestic-transfer-bot
```
نتیجه‌ی درست: چند خط که با `Your identification has been saved in` شروع می‌شود. (اگر پرسید `Overwrite (y/n)?`: اگر Secret آن در GitHub هست و کار می‌کند `n`، وگرنه `y` و همه‌ی «الف» تا «ت» از نو.)

```bash
printf 'restrict,command="%s" %s\n' "$HOME/bin/deploy-domestic-transfer-bot.sh" "$(cat ~/.ssh/gha_domestic_transfer_bot.pub)" >> ~/.ssh/authorized_keys
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
chmod 600 ~/.ssh/authorized_keys
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

```bash
grep -c 'gha-domestic-transfer-bot$' ~/.ssh/authorized_keys
```
نتیجه‌ی درست: یک خط: `1`. اگر `2` یا بیشتر بود (این بخش را چند بار زده‌اید)، خط‌ها را با `sed -i '/gha-domestic-transfer-bot$/d' ~/.ssh/authorized_keys` پاک کنید و دو دستور `printf` و `chmod` بالا را دوباره بزنید.

این کلید **فقط** همین اسکریپت را اجرا می‌کند (`command=`)؛ نه شِل می‌گیرد، نه پورت باز می‌کند، نه به پروژه‌ی دیگری دسترسی دارد (`restrict`).

**ب) آزمایش کلید روی خودِ سرور.** اگر با `root` وارد می‌شوید، اول ببینید SSH ورودِ `root` با کلید را اجازه می‌دهد:
```bash
sudo sshd -T | awk '/^permitrootlogin /{print $2; exit}'
```
نتیجه‌ی درست: یک خط: `yes` یا `prohibit-password` یا `without-password`. اگر `no` بود، یا در `/etc/ssh/sshd_config` مقدار `PermitRootLogin prohibit-password` بگذارید و `sudo systemctl reload ssh` بزنید، یا همه‌ی گام‌ها را با یک کاربر معمولیِ دارای sudo انجام دهید.

```bash
ssh -i ~/.ssh/gha_domestic_transfer_bot -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -p "$(sudo sshd -T | awk '/^port /{print $2; exit}')" "$(whoami)@127.0.0.1"
```
نتیجه‌ی درست: یک خط: `domestic-transfer-bot is already at <شناسه>; nothing to deploy` و ارتباط خودش بسته می‌شود. اگر رمز خواست یا `Permission denied (publickey)` داد، «الف» را دوباره بررسی کنید. اگر شِلِ سرور باز شد، خط `restrict,command=` ثبت نشده؛ `exit` بزنید و «الف» را دوباره بزنید.

**پ) جمع کردن مقدارها برای GitHub.** هر دستور زیر **فقط یک خط** چاپ می‌کند و همان یک خط مقدارِ یکی از Secretهاست. هر مقدار را **بلافاصله** در GitHub بچسبانید (بخش «ت») و بعد دستور بعدی را بزنید تا قاطی نشوند.

۱. برای `DEPLOY_HOST`:
```bash
curl -4 -s ifconfig.me; echo
```
نتیجه‌ی درست: یک خط: IP سرور، مثل `203.0.113.10`.

۲. برای `DEPLOY_PORT`:
```bash
sudo sshd -T | awk '/^port /{print $2; exit}'
```
نتیجه‌ی درست: یک خط: یک عدد، معمولاً `22`.

۳. برای `DEPLOY_USER`:
```bash
whoami
```
نتیجه‌ی درست: یک خط: نام کاربر، مثل `root`.

۴. برای `DEPLOY_KNOWN_HOSTS`:
```bash
ssh-keyscan -t ed25519 -p "$(sudo sshd -T | awk '/^port /{print $2; exit}')" "$(curl -4 -s ifconfig.me)" 2>/dev/null
```
نتیجه‌ی درست: یک خط که با IP سرور (یا اگر پورت ۲۲ نیست با `[IP]:پورت`) شروع و با `ssh-ed25519 AAAA...` ادامه پیدا می‌کند. اگر هیچ چیزی چاپ نکرد، SSH سرور از بیرون جواب نمی‌دهد (فایروال)؛ روش ۲ را ببینید. اگر می‌خواهید GitHub با دامنه وصل شود، به‌جای `$(curl -4 -s ifconfig.me)` همان دامنه را بگذارید و همان دامنه را در `DEPLOY_HOST` بنویسید.

۵. برای `DEPLOY_SSH_KEY`:
```bash
base64 -w0 ~/.ssh/gha_domestic_transfer_bot; echo
```
نتیجه‌ی درست: یک خط طولانی از حروف و عدد، بدون فاصله، که معمولاً با `LS0tLS1CRUdJTi` شروع می‌شود.

**ت) ثبت در GitHub:** این صفحه را باز کنید: https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/secrets/actions/new

برای هر ردیف یک بار: در **Name** نام را دقیقاً همین‌طور (حروف بزرگ، بدون فاصله) و در **Secret** خروجیِ یک‌خطیِ همان دستور را بچسبانید و **Add secret** بزنید. اگر Secretی با **دقیقاً** همین نام از قبل هست (مثلاً `DEPLOY_HOST` روش قدیمی)، به‌جای ساختن، روی مداد کنارش (Update) بزنید و مقدار تازه را بگذارید. ⚠️ `DEPLOY_SSH_KEY` یک Secret **تازه** است: کلید را در Secret قدیمیِ `DEPLOY_SSH_KEY_B64` نگذارید (اسمش شبیه است ولی خوانده نمی‌شود و خطای `old auto-deploy setup found` می‌دهد)؛ دکمه‌ی سبز **New repository secret** را بزنید.

| Name | مقدار | از کجا |
|---|---|---|
| `DEPLOY_HOST` | IP یا دامنه‌ی سرور | دستور ۱ در «پ» |
| `DEPLOY_PORT` | پورت SSH | دستور ۲ در «پ» |
| `DEPLOY_USER` | نام کاربر سرور | دستور ۳ در «پ» |
| `DEPLOY_KNOWN_HOSTS` | کلید شناسایی سرور (یک خط) | دستور ۴ در «پ» |
| `DEPLOY_SSH_KEY` | کلید خصوصی به شکل یک‌خطی | دستور ۵ در «پ» |

نتیجه‌ی درست: در https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/secrets/actions زیر **Repository secrets** دقیقاً همین پنج نام دیده می‌شود. GitHub مقدار را دوباره نشان نمی‌دهد و این عادی است؛ برای اصلاح، روی مداد کنارش (Update) بزنید.

این نام‌ها فقط داخل همین مخزن معنی دارند؛ مخزن‌های دیگر Secretهای جدای خودشان را دارند. متغیر دیگری لازم نیست.

**ث) آزمایش:** این صفحه را باز کنید: https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/actions/workflows/tests.yml

دکمه‌ی **Run workflow** ← Branch: `main` ← دکمه‌ی سبز **Run workflow**. چند ثانیه بعد صفحه را تازه کنید و روی اجرای جدید بزنید.

نتیجه‌ی درست: job تست و بعد `deploy` هر دو سبز (✓) می‌شوند و در `deploy` ← مرحله‌ی `Deploy to server over SSH` خط آخر `domestic-transfer-bot deployed <شناسه>` یا `domestic-transfer-bot is already at <شناسه>; nothing to deploy` است. هر دو یعنی موفق. هشدارِ زردِ `Node.js ... deprecated` بی‌خطر است. اگر قرمز شد، خطِ `::error::` یا خطِ `ERROR:` را در جدول خطاها پیدا کنید.

**ج) پاک کردن کلید خصوصی از سرور** (فقط **بعد از** سبز شدنِ «ث»؛ نسخه‌ی GitHub کافی است و کلید عمومی و خط `authorized_keys` می‌مانند):
```bash
rm ~/.ssh/gha_domestic_transfer_bot
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

## روش ۲ — تایمر روی خودِ سرور (بدون کلید در GitHub)

سرور هر ۲ دقیقه `git fetch` می‌زند و فقط اگر commit جدیدی روی `main` بود، مستقر می‌کند. ⚠️ این روش منتظر تست‌های GitHub **نمی‌ماند**. این‌ها را با **همان کاربرِ صاحبِ پروژه** (نه بعد از `sudo -i`) و عیناً بزنید؛ `$USER` و `$HOME` خودکار پر می‌شوند.

**۱. فایل سرویس:**
```bash
sudo tee /etc/systemd/system/deploy-domestic-transfer-bot.service >/dev/null <<EOF
[Unit]
Description=Auto-deploy domestic-transfer-bot from GitHub main
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$USER
ExecStart=$HOME/bin/deploy-domestic-transfer-bot.sh
TimeoutStartSec=1800
EOF
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۲. فایل تایمر:**
```bash
sudo tee /etc/systemd/system/deploy-domestic-transfer-bot.timer >/dev/null <<'EOF'
[Unit]
Description=Check GitHub for new domestic-transfer-bot commits every 2 minutes

[Timer]
OnBootSec=2min
OnUnitInactiveSec=2min

[Install]
WantedBy=timers.target
EOF
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۳.**
```bash
sudo systemctl daemon-reload
```
نتیجه‌ی درست: هیچ چیزی چاپ نمی‌شود.

**۴.**
```bash
sudo systemctl enable --now deploy-domestic-transfer-bot.timer
```
نتیجه‌ی درست: یک خط `Created symlink ... deploy-domestic-transfer-bot.timer ...` (بار دوم چیزی چاپ نمی‌کند).

**۵. بررسی:**
```bash
grep -E '^(User|ExecStart)=' /etc/systemd/system/deploy-domestic-transfer-bot.service
```
نتیجه‌ی درست: دو خط: `User=` با نام کاربر شما (نه خالی) و `ExecStart=` با مسیر `.../bin/deploy-domestic-transfer-bot.sh` (برای `root`: `/root/bin/...`).

```bash
systemctl list-timers deploy-domestic-transfer-bot.timer --no-pager
```
نتیجه‌ی درست: یک ردیف با `deploy-domestic-transfer-bot.timer` و زمان اجرای بعدی (`NEXT`).

```bash
sudo journalctl -u deploy-domestic-transfer-bot -n 20 --no-pager
```
نتیجه‌ی درست: بعد از حداکثر ۲ دقیقه، خط `nothing to deploy` یا `deployed <شناسه>`.

## تأیید نهایی

بعد از یک پوش آزمایشی به `main` (یا Run workflow)، روی سرور این دستورها را جدا بزنید:

```bash
git -C /opt/domestic-messenger-transfer-bot log --oneline -1
```
نتیجه‌ی درست: یک خط که شناسه‌ی اولش با آخرین commit در https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/commits/main یکی است.

```bash
cat /opt/domestic-messenger-transfer-bot/.git/deployed-domestic-transfer-bot
```
نتیجه‌ی درست: شناسه‌ی کامل همان commit (یعنی اسکریپت آن را کامل مستقر کرده).

```bash
systemctl is-active domestic-transfer-bot
```
نتیجه‌ی درست: (فقط نمونه‌ی الف) یک خط: `active`.

```bash
curl -s http://127.0.0.1:8080/api/v1/health; echo
```
نتیجه‌ی درست: (فقط نمونه‌ی الف) یک خط که با `{"ok":true` شروع می‌شود (اگر `API_PORT` را عوض کرده‌اید، همان عدد را به‌جای `8080` بگذارید).

```bash
sudo docker compose -f /opt/domestic-messenger-transfer-bot/docker-compose.yml ps
```
نتیجه‌ی درست: (فقط نمونه‌ی ب) ردیف کانتینر ربات با وضعیت `Up` یا `healthy`.

```bash
curl -s http://127.0.0.1:8080/api/v1/health; echo
```
نتیجه‌ی درست: (فقط نمونه‌ی ب) یک خط که با `{"ok":true` شروع می‌شود.

در تلگرام به ربات `/start` بفرستید؛ باید منو بیاید (صفحه‌ی [۰۶ — لاگ و سلامت](06-لاگ-و-بررسی-سلامت.md)).

## خاموش کردن موقت و برگشت به نسخه‌ی قبل

| کار | روش ۱ | روش ۲ |
|---|---|---|
| خاموش موقت | https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/variables/actions/new ← Name: `DEPLOY_ENABLED`، Value: `false` | `sudo systemctl disable --now deploy-domestic-transfer-bot.timer` |
| روشن دوباره | Variable `DEPLOY_ENABLED` را حذف کنید | `sudo systemctl enable --now deploy-domestic-transfer-bot.timer` |

**برگشت به نسخه‌ی قبل:** راه درست این است که تغییرِ خراب را در GitHub برگردانید (دکمه‌ی **Revert** در صفحه‌ی Pull Request، یا `git revert <شناسه>` و پوش)؛ همان برگشت هم خودکار مستقر می‌شود. اگر روی سرور دستی برمی‌گردید ([۰۷ — به‌روزرسانی](07-بروزرسانی-ربات.md))، **اول** استقرار خودکار را خاموش کنید؛ وگرنه اسکریپت با `checked-out branch is 'HEAD'` متوقف می‌شود (عمداً). بعد از درست شدن برنچ در GitHub، روی سرور `git checkout main` بزنید و دوباره روشنش کنید.

## اضافه کردن پروژه‌ی دیگری به همین سرور

- برای آن پروژه صفحه‌ی استقرار خودکارِ **خودِ آن مخزن** را دنبال کنید؛ همه‌ی نام‌های آن (alias، کلیدها، اسکریپت، sudoers، تایمر) با این پروژه فرق دارد.
- `git remote set-url` را فقط در پوشه‌ی **همان** پروژه بزنید (اول `pwd`).
- کلید عمومیِ این پروژه را به مخزن دیگری ندهید (GitHub قبول نمی‌کند: `Key is already in use`).
- بعد از راه‌اندازیِ پروژه‌ی جدید، این پروژه را هم یک بار بیازمایید:

```bash
ssh -T git@github.com-domestic-transfer-bot
```
نتیجه‌ی درست: `Hi akhbarefarsiir-cell/domestic-messenger-transfer-bot! You've successfully authenticated, but GitHub does not provide shell access.`

## جدول خطاها

خطا را کجا ببینید: روش ۱ ← https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/actions ← آخرین اجرا ← job `deploy` ← مرحله‌ی `Deploy to server over SSH`؛ روش ۲ ← `sudo journalctl -u deploy-domestic-transfer-bot -n 50 --no-pager`؛ همیشه ← `tail -n 50 ~/deploy-domestic-transfer-bot.log`.

### هنگام راه‌اندازی روی سرور (گام ۱ تا ۵)

| نشانه | علت محتمل | راه‌حل | صفحه |
|---|---|---|---|
| `cd: too many arguments`، `command not found` یا `syntax error` عجیب | متن فارسی یا کامنت وارد خط کد شده، بخشی از بلوک کپی شده، یا چند بلوک با هم کپی شده | قانون‌های طلایی ۱ و ۳؛ اگر اسکریپت ساخته شده: `rm ~/bin/deploy-domestic-transfer-bot.sh` و گام ۳ از اول | — |
| `Permission denied (publickey)` هنگام `ssh -T`، `git fetch` یا اجرای اسکریپت | کلید عمومیِ ۲-۴ در Deploy keys **همین** مخزن نیست (یا در مخزن دیگری است، یا ناقص کپی شده) | https://github.com/akhbarefarsiir-cell/domestic-messenger-transfer-bot/settings/keys ؛ ۲-۴ و ۲-۵ دوباره؛ تا ۲-۸ «Hi ...» نگفته جلو نروید | [۰۱](01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md) |
| `Key is already in use` هنگام Add key | همین کلید قبلاً به مخزن دیگری داده شده | کلید را پاک و تازه بسازید (۲-۳) | — |
| `Could not resolve hostname github.com-domestic-transfer-bot` | بلوک alias در `~/.ssh/config` نیست یا با کاربر دیگری ساخته شده | ۲-۶ و ۲-۷ با همان کاربر | — |
| `Bad owner or permissions on ~/.ssh/config` | سطح دسترسی فایل باز است | `chmod 600 ~/.ssh/config` | — |
| `Repository not found` هنگام `git fetch` | remote به مخزن دیگری اشاره می‌کند یا یک بلوک عمومیِ `Host github.com` کلیدِ پروژه‌ی دیگری را می‌دهد | `git remote get-url origin` و `grep -A4 '^Host github.com-domestic-transfer-bot' ~/.ssh/config` را با گام ۲ مقایسه کنید | [۰۱](01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md) |
| `ERROR: origin is '...' but domestic-transfer-bot expects '...'` | remote هنوز آدرس قدیمیِ `git@github.com:` یا `https://` است، یا هنگام راه‌اندازی پروژه‌ی دیگری عوض شده | ۲-۹ و ۲-۱۰ | [۰۱](01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md) |
| `fatal: detected dubious ownership in repository` | پوشه‌ی پروژه مالِ کاربر دیگری است | همه‌ی گام‌ها را با صاحبِ پوشه بزنید (`stat -c %U /opt/domestic-messenger-transfer-bot` نامش را نشان می‌دهد) | — |
| `ERROR: checked-out branch is 'HEAD', expected 'main'` | برای برگشت دستی `git checkout <شناسه>` زده‌اید | بخش «خاموش کردن موقت و برگشت»؛ بعد `git checkout main` | — |
| `ERROR: tracked files were changed on the server` | فایلی از پروژه روی سرور دستی ویرایش شده (اسکریپت عمداً چیزی را پاک نمی‌کند) | `git status` و `git diff`؛ اگر تغییر لازم نیست `git checkout -- <فایل>`؛ اگر لازم است، آن را در GitHub commit کنید | — |
| `fatal: Not possible to fast-forward, aborting.` | تاریخچه‌ی برنچ در GitHub بازنویسی شده (force-push) یا روی سرور commit محلی زده‌اید | `git status` و `git log --oneline -5 origin/main`؛ فقط اگر مطمئنید نسخه‌ی سرور چیز لازمی ندارد: `git reset --hard origin/main` | — |
| `sudo: a password is required` | فایل sudoers ساخته نشده، با کاربر دیگری ساخته شده، پوشه‌ی پروژه جابه‌جا شده، یا دستورِ اسکریپت با sudoers یکی نیست | گام ۴ را در پوشه‌ی فعلی پروژه و با همان کاربر دوباره بزنید | — |
| `ERROR: another deploy of domestic-transfer-bot is still running` | استقرار قبلی بیش از ۱۵ دقیقه طول کشیده (pip یا Docker گیر کرده) | `tail -n 50 ~/deploy-domestic-transfer-bot.log` و لاگ سرویس | [۰۶](06-لاگ-و-بررسی-سلامت.md) |
| `Process exited with status 127` یا `command not found` برای `pip`/`alembic` در لاگ | برنامه در مسیری نصب شده که در اتصال غیرتعاملی پیدا نمی‌شود | اسکریپت استاندارد `~/.local/bin` را خودش به PATH اضافه می‌کند؛ اگر اسکریپت قدیمی است، گام ۳ را از نو بزنید | — |
| `ERROR: service ... is not active after deploy` یا `ERROR: container ... is not running` یا `health check failed` | کد جدید هنگام شروع خطا داد | لاگ سرویس یا کانتینر (دستورِ داخلِ همان پیام)؛ برگشت: بخش «خاموش کردن موقت و برگشت» | [۰۶](06-لاگ-و-بررسی-سلامت.md) |
| `No such file or directory` برای `deploy-domestic-transfer-bot.sh` | اسکریپت ساخته نشده، یا `DEPLOY_USER` با کاربرِ سازنده‌ی اسکریپت فرق دارد | `ls -l ~/bin/deploy-domestic-transfer-bot.sh` با همان کاربر `DEPLOY_USER` | — |

### در GitHub Actions (روش ۱)

| نشانه | علت محتمل | راه‌حل | صفحه |
|---|---|---|---|
| job `deploy` خاکستری/Skipped است | تست‌ها قرمز شده‌اند، پوش یا Run workflow روی برنچی غیر از `main` بوده، یا Variable `DEPLOY_ENABLED` مقدار `false` دارد | اول تست‌ها را درست کنید؛ Branch را `main` بگذارید؛ Variable را حذف کنید | — |
| job `deploy` سبز با هشدار زرد `auto-deploy is not configured` و سرور به‌روز نشد | هیچ Secretِ `DEPLOY_*` دیده نمی‌شود: در تب Variables یا Environment ساخته شده‌اند، یا در مخزن دیگری | روش ۱ ← «ت» در **Repository secrets** | — |
| در لاگ `appleboy/ssh-action`، `getKeyFile error: ssh: no key found` یا مسیر یک اسکریپت قدیمی (مثل `deploy.sh`) دیده می‌شود | workflowِ برنچ `main` هنوز نسخه‌ی قدیمی است: PRِ این صفحه هنوز در `main` merge نشده، یا یک اجرای قدیمی را با Re-run دوباره اجرا کرده‌اید (Re-run همان workflow قدیمی را اجرا می‌کند) | اول PR را در `main` merge کنید؛ بعد از روش ۱ ← «ث» یک اجرای **تازه** با Run workflow بزنید، نه Re-run | — |
| `::error::old auto-deploy setup found (secret DEPLOY_SSH_KEY_B64)` | Secret قدیمی `DEPLOY_SSH_KEY_B64` هست ولی Secret جدید `DEPLOY_SSH_KEY` نیست (یا نساخته‌اید، یا کلید جدید را اشتباهی در همان `DEPLOY_SSH_KEY_B64` گذاشته‌اید). معمولاً بعد از عوض کردن برنچ استقرار هم اولین بار همین دیده می‌شود | از اول شروع نکنید: در صفحه‌ی Secrets ببینید پنج نام روش ۱ ← «ت» هست؛ هر کدام نیست با **New repository secret** بسازید (اگر کلید خصوصی را از سرور پاک کرده‌اید، روش ۱ ← «الف» را دوباره بزنید)؛ بعد `DEPLOY_SSH_KEY_B64` را پاک کنید و Run workflow | — |
| `::error::missing repository secrets: ...` | فقط بعضی Secretها ساخته شده یا نامشان اشتباه است | Secretهای نام‌برده را دقیقاً با همان نام بسازید | — |
| `secret DEPLOY_HOST must be only the server IP or domain` یا `hostname contains invalid characters` | در `DEPLOY_HOST` چیزی غیر از IP/دامنه هست (`http://`، `user@`، `:22`، خطِ `root@...#`) | فقط خروجیِ دستور ۱ «پ» | — |
| `secret DEPLOY_PORT must be only a number` | در `DEPLOY_PORT` چیزی غیر از عدد هست | فقط خروجیِ دستور ۲ «پ» | — |
| `secret DEPLOY_SSH_KEY holds a PUBLIC key` | محتوای `.pub` به‌جای کلید خصوصی گذاشته شده | فقط خروجیِ دستور ۵ «پ» | — |
| `DEPLOY_SSH_KEY is not a valid private key`، `error in libcrypto`، `ssh: no key found` یا `base64: invalid input` | Secret ناقص کپی شده یا چیز دیگری (مثلاً خطِ `root@...#`) همراهش کپی شده | Secret را با خروجیِ یک‌خطیِ دستور ۵ «پ» به‌روز کنید؛ اگر کلید را از سرور پاک کرده‌اید: `sed -i '/gha-domestic-transfer-bot$/d' ~/.ssh/authorized_keys` و روش ۱ «الف» تا «ت» از نو | — |
| `secret DEPLOY_KNOWN_HOSTS has no line for ...` یا `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` با `DEPLOY_HOST`/`DEPLOY_PORT` نمی‌خواند (یکی IP و دیگری دامنه، پورت متفاوت) یا سرور دوباره نصب شده | دستور ۴ «پ» را با همان IP/دامنه و پورت دوباره بزنید و Secret را به‌روز کنید | [۱۵](15-انتقال-به-سرور-جدید.md) |
| `Permission denied (publickey)` برای کاربرِ سرور (مثلاً `root@...`) | خط `authorized_keys` ثبت نشده، `DEPLOY_USER` با کاربرِ «الف» فرق دارد، `PermitRootLogin no` است، یا `DEPLOY_SSH_KEY` مالِ کلید دیگری است | روش ۱ ← «الف» و «ب» باید روی سرور جواب درست بدهند | — |
| `git@github.com: Permission denied (publickey)` و `exit code 128` | اتصال GitHub به سرور درست است ولی خودِ سرور نمی‌تواند کد را بگیرد: گام ۲ کامل نشده | گام ۲ تا ۲-۸ «Hi ...» بگوید و گام ۵ بی‌خطا شود؛ بعد دوباره Run workflow | [۰۱](01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md) |
| `Connection timed out` یا `Connection refused` | پورت SSH از اینترنت بسته است، فایروال فقط IPهای خاص را راه می‌دهد، یا `DEPLOY_PORT` اشتباه است | پورت را باز کنید یا روش ۲ | [۱۳](13-نکات-امنیتی.md) |
| مرحله‌ی SSH مدت طولانی زرد می‌ماند و بعد با timeout تمام می‌شود | اسکریپتِ قدیمی خروجی را مستقیم به SSH می‌فرستاد یا کانتینر کانال را باز نگه می‌داشت | گام ۳ را با اسکریپت استاندارد از نو بزنید (خروجی به `~/deploy-domestic-transfer-bot.log` می‌رود)؛ اجرای گیرکرده را در Actions با **Cancel workflow** ببندید | — |
| اجرا موفق است ولی رفتار برنامه عوض نشده یا هر پیام دو بار جواب داده می‌شود | یک نسخه‌ی قدیمی (سرویس یا کانتینر دیگری با همان توکن) هنوز روشن است، یا سرویس ری‌استارت نشده | بخش «برچیدن راه‌اندازی قدیمی» و «تأیید نهایی» | [۰۶](06-لاگ-و-بررسی-سلامت.md) |

### در تایمر (روش ۲)

| نشانه | علت محتمل | راه‌حل | صفحه |
|---|---|---|---|
| تایمر در `list-timers` نیست | `enable --now` زده نشده یا فایل‌ها ساخته نشده‌اند | روش ۲ را دوباره بزنید | — |
| `status=217/USER` در لاگ | خط `User=` خالی است (فایل با `sudo -i` یا کاربر دیگری ساخته شده) | روش ۲ را با همان کاربرِ صاحبِ پروژه دوباره بزنید | — |
| `status=203/EXEC` در لاگ | مسیر `ExecStart` با جای واقعیِ اسکریپت نمی‌خواند | `grep ExecStart /etc/systemd/system/deploy-domestic-transfer-bot.service` و `ls -l ~/bin/deploy-domestic-transfer-bot.sh` | — |

بعدی: [۰۸ — بکاپ و بازیابی](08-بکاپ-و-بازیابی.md)
