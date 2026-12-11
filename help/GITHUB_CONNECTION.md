# اتصال سرور به GitHub

به‌جای اینکه هر بار کد جدید را zip بگیرید و دستی روی سرور جایگزین کنید، سرور می‌تواند مستقیم از GitHub کد را بکشد (`git pull`). این راهنما یک بار برای همیشه این اتصال را برقرار می‌کند.

## چرا کلید SSH و نه رمز/توکن؟

مخزن کد خصوصی است، پس سرور برای خواندنش به یک نوع احراز هویت نیاز دارد. **کلید SSH اختصاصی و فقط‌خواندنی** بهترین گزینه است — چون:
- توکن‌های متنی (Personal Access Token) طولانی‌اند و موقع کپی‌پیست در برخی ترمینال‌ها به‌راحتی خراب می‌شوند (نمونه‌ی واقعی در [رفع اشکال رایج](TROUBLESHOOTING.md#secret-corruption))
- کلید SSH را خودِ سرور می‌سازد و کلید خصوصی هیچ‌وقت از روی سرور خارج نمی‌شود
- می‌توانید در تنظیمات GitHub آن را «فقط‌خواندنی» (بدون اجازه‌ی نوشتن/push) بسازید

## مراحل

### ۱. ساخت کلید SSH روی سرور

با کاربر `dastyar`:
```bash
ssh-keygen -t ed25519 -C "server-deploy" -f ~/.ssh/dastyar_modir_deploy -N ""
```
(`-N ""` یعنی بدون رمز عبور روی خودِ کلید — چون قرار است بدون دخالت دستی استفاده شود.)

### ۲. نمایش کلید عمومی

```bash
cat ~/.ssh/dastyar_modir_deploy.pub
```
کل خروجی (یک خط، با `ssh-ed25519` شروع می‌شود) را کپی کنید.

### ۳. افزودن به GitHub به‌عنوان Deploy Key

1. به آدرس `github.com/<یوزرنیم>/<نام‌مخزن>/settings/keys` بروید
2. «Add deploy key» را بزنید
3. یک اسم بگذارید (مثلاً `server-deploy`)
4. کلید عمومی مرحله‌ی قبل را در کادر «Key» پیست کنید
5. تیک «Allow write access» را **نزنید** — این کلید فقط باید بتواند بخواند، نه بنویسد
6. «Add key»

### ۴. گفتن به SSH که برای GitHub از این کلید استفاده کند

```bash
cat > ~/.ssh/config << 'EOF'
Host github.com
    IdentityFile ~/.ssh/dastyar_modir_deploy
    IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config
```

### ۵. تست اتصال

```bash
ssh -T git@github.com
```
اولین بار می‌پرسد «Are you sure you want to continue connecting?» — بنویسید `yes`. اگر پیام «Hi .../...! You've successfully authenticated, but GitHub does not provide shell access.» را دیدید، یعنی درست کار می‌کند.

### ۶. کلون کردن مخزن

اگر کد از قبل روی سرور هست (مثلاً از یک zip قبلی)، اول از `.env` بکاپ بگیرید:
```bash
cp ~/dastyar-modir/.env ~/env-backup
```

بعد کلون تازه بگیرید و جایگزین کنید:
```bash
git clone git@github.com:<یوزرنیم>/<نام‌مخزن>.git ~/dastyar-modir-new
git -C ~/dastyar-modir-new checkout claude/saas-multi-tenant-platform-ywoyhg
cp ~/env-backup ~/dastyar-modir-new/.env
mv ~/dastyar-modir ~/dastyar-modir-old-backup
mv ~/dastyar-modir-new ~/dastyar-modir
pip install --user -r ~/dastyar-modir/requirements.txt
```

از این به بعد، برای گرفتن آخرین تغییرات کافی است:
```bash
cd ~/dastyar-modir
git pull origin claude/saas-multi-tenant-platform-ywoyhg
```

## مرحله‌ی بعد

این اتصال فقط دستی است — یعنی شما باید `git pull` را خودتان بزنید. برای اینکه این کار کاملاً خودکار شود (سرور خودش هر تغییری را بکشد)، به [آپدیت خودکار](AUTO_DEPLOY.md) بروید.
