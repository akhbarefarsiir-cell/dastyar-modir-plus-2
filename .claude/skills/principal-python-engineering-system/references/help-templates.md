# Help folder — templates (index, README, pages, Telegram)
Index structure:
  purpose line → install-method table → "I want to…" table → parts 1–6 tables (file, subject) →
  old-to-new number table (when relevant) → ready-made README snippet.

README snippet:
  a section "راهنما (پوشه‌ی help/)" with a link to the index and the flow:
  ۱) get code and configure ← ۲) install ← ۳) side services ← ۴) daily operation ←
  ۵) technical reference ← ۶) security, troubleshooting, migration, uninstall.

Install page:
  1 What you need ·
  2 Verify prerequisites (commands + expected output) ·
  3 Step-by-step install, each as: Step / Where / Command / What it does / Expected result / If it fails ·
  4 First-run verification ·
  5 Troubleshooting table ·
  6 Link to next page.

Troubleshooting table:
  | Symptom | Likely cause | Fix | Related page |

Config page table:
  | Field | Type | Required | Default | Where to get it | What breaks if wrong | Bootstrap or UI |

Uninstall page.
  Intro, verbatim:
  "این صفحه می‌گوید چطور ربات را کامل از سیستم یا سرورتان پاک کنید —
   بسته به اینکه با Docker نصب کرده‌اید یا بدون Docker، روی ویندوز یا لینوکس/اوبونتو.
   هر بخش را فقط برای روشِ نصبِ خودتان دنبال کنید."
  Then in this order:
    1 back up data first ·
    2 stop the service ·
    3 remove containers/images/volumes (Docker) OR the NSSM/systemd service ·
    4 delete the project folder ·
    5 remove deploy keys (server and GitHub), GitHub Actions secrets and tokens ·
    6 verify nothing is still running or listening.
  One section per supported install method, plus side services.

Telegram bot projects also document:
  creating the bot in BotFather and getting the token; polling vs webhook;
  admin/superadmin model; forced subscription and channel access;
  behavior on restart, Telegram failure and duplicate updates.
