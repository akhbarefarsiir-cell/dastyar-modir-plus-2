# Telegram Menu Contract

The exact labels may be localized; callback/action identifiers are stable internal contracts.

> Revision note: this file now encodes the onboarding-first flow (Force-Subscription Gate →
> workspace naming → Pre-Subscription Menu → Post-Subscription Main Panel) and the per-channel
> configuration model. It supersedes the flat global "Templates / Formatting Rules / Queue"
> items from the earlier draft — those are now scoped per channel under "مدیریت کانال‌ها"
> (see REQ-CHCFG-001..005, WF-000, WF-002).

```text
/start
└── Force-Subscription Gate   (REQ-ONB-001..006, WF-000)
    ├── [Channel/Group #1 — Join]      (admin-configured, URL button; t.me/<username> when no link)
    │   └── [✅ عضو شدم]                 (callback fsub:check)
    ├── [Channel/Group #2 — Join]
    │   └── [✅ عضو شدم]
    ├── ... one row pair per configured required channel/group
    │
    ├── checked on /start AND every user update (ForceSubscriptionMiddleware); platform admins bypass
    ├── on "✅ عضو شدم" click:
    │   ├── bot calls getChatMember for EACH required target (positive result cached ≤10 min,
    │   │   "not a member" never cached; restricted counts only with is_member)
    │   ├── all joined  → pass Gate → the blocked message is replayed (user's action continues),
    │   │                 otherwise main menu / Workspace Naming step
    │   └── any missing → error "شما هنوز در همه کانال‌ها عضو نشده‌اید" (Gate stays open)
    └── a channel the bot can no longer check is skipped (never locks users out);
        platform admins get one alert per channel
    │
    ↓ (Gate passed)
Workspace Naming            (free-text FSM step — REQ-ONB-007)
    └── user sends a name → Welcome message
    ↓
Pre-Subscription Menu       (REQ-ONB-008/009/010)
    ├── Row 1 (full width, alone): آموزش راه‌اندازی ربات
    │     (subscription purchase / free-trial / coordinated-activation guide only)
    ├── Row 2 (full width, alone): معرفی ربات
    │     └── sub-buttons introducing bot capabilities (channel management, etc.)
    ├── Row 3 (two buttons, same row):
    │     ├── اشتراک تستی ۳ روزه - رایگان  → free-trial request/activation flow
    │     └── خرید اشتراک                  → subscription purchase flow
    ├── Row 4 (full width, alone): ارتباط با پشتیبانی
    │     → opens https://t.me/<SUPPORT_USERNAME> (.env) directly (no FSM step)
    └── Row 5 (full width, alone): کانال اطلاع‌رسانی ربات
          → opens https://t.me/<ANNOUNCEMENT_CHANNEL_USERNAME> (.env) directly (no FSM step)

    Both "اشتراک تستی" success and "خرید اشتراک" success drop the user straight
    into the Post-Subscription Main Panel — no back-button needed (REQ-ONB-010).

    ↓ (trial activated OR purchase completed)
Post-Subscription Main Panel
    ├── 1. آموزش کار با ربات        (post-activation usage guide, per-section)
    ├── 2. مدیریت کانال‌ها           (Channel Management — see submenu below)
    ├── 3. انتخاب کانال/کانال‌های پیش‌فرض
    │        (choose default destination channel(s) for forwarded/manual content — REQ-CHCFG-005)
    ├── 4. مدیریت ادمین‌ها
    ├── 5. وضعیت اعتبار             (subscription/credit status)
    ├── 6. گزارش‌ها
    ├── 7. پشتیبانی
    ├── 8. کانال اطلاع‌رسانی ربات
    ├── 9. پیام‌رسان‌های داخلی      (per-module Rubika/Bale/Eitaa on/off — one button per module;
    │        turning one on is what makes its per-channel "🔄 اتصال به ..." button in
    │        مدیریت کانال‌ها reachable at all)
    │        └── 🔌 ربات‌های انتقال    (pair with standalone transfer bots over Transfer
    │              Protocol v1: address + one-time code from that bot's own menu; view
    │              messengers ready there, last send error; 🗑 قطع اتصال with confirm.
    │              Hidden when the platform flag transfer_bots_enabled is off.
    │              bot/handlers/transfer_bots.py, callbacks tb:*)
    └── 10. تنظیمات                 (workspace rename, language)

    ├── 2.1 مدیریت کانال‌ها → submenu
    │   ├── [Channel A]  [Channel B]  ...   (one button per already-added channel)
    │   ├── اضافه کردن کانال
    │   └── بازگشت به صفحه اصلی
    │
    │   Per-channel settings (opened from a [Channel] button — REQ-CHCFG-001..004):
    │   ├── امضا و قالب محتوا           (signature / content template)
    │   ├── واترمارک/لوگو               (add / reposition / remove / replace)
    │   ├── پاکسازی و قالب‌مندی متن     (free-form custom clean-caption rules the
    │   │                                 workspace authors itself)
    │   ├── پاکسازی پیش‌فرض متن         (every default/built-in rule toggle lives here:
    │   │                                 the general-rules bundle — bare trailing
    │   │                                 links/mentions, "ادامه مطلب", "منبع:" —
    │   │                                 plus six named, fixed rules removing
    │   │                                 Telegram IDs/hashtags/external+internal
    │   │                                 links/external+internal hyperlinks. All
    │   │                                 on by default; each of the six named
    │   │                                 rules is independently toggleable per
    │   │                                 channel with its own removal scope
    │   │                                 (whole line vs. matched text only),
    │   │                                 falling back to the platform-wide
    │   │                                 default for a rule this channel never
    │   │                                 touched)
    │   ├── اتصال به روبیکا             (link this channel to a Rubika chat + its settings)
    │   ├── اتصال به بله                (link this channel to a Bale chat + its settings)
    │   ├── اتصال به ایتا               (link this channel to an Eitaa chat + its settings)
    │   ├── 🔁 ربات‌های انتقال           (any number of destinations on paired transfer bots:
    │   │                                 pick an existing one, or create one there — pick
    │   │                                 messenger → name → chat id/link → test message →
    │   │                                 link, or "link anyway"/"discard" if the test fails;
    │   │                                 tap a linked one to remove it. callbacks chtb:*)
    │   ├── فونت این کانال              (per-weight bold/medium/regular font override for this
    │   │                                 channel's own "🎴 تولید محتوای تصویری" only — falls back
    │   │                                 to the platform-wide default font when unset)
    │   └── صف انتشار
    │         └── modes: فوری (immediate) / زمان‌دار (scheduled) /
    │                     دوره‌ای/تکرارشونده (recurring) / پیش‌نویس (draft)

Platform Admin is a separate surface:
 /admin
 ├── Dashboard
 ├── Users
 ├── Workspaces
 ├── Plans
 ├── Payments
 ├── Modules / Features
 ├── 🔒 عضویت اجباری      (permission platform.force_subscription; callbacks padmin:fsub_*)
 │    ├── ✅/⬜ on/off switch for the whole gate (padmin:fsub_feature_toggle, flag force_subscription_enabled)
 │    ├── <channel>  → edit title / chat_id / link / order, 🧪 test, enable/disable,
 │    │                🗑 delete → confirm (padmin:fsub_delete:<id> → padmin:fsub_delyes:<id>)
 │    └── ➕ افزودن  → title → forwarded post | @username | -100… id | t.me link
 │                     (live check: bot must be admin; numeric id, title and invite link
 │                      fetched; link asked only when the bot can't make one) — audited
 ├── 🔐 امنیت دو مرحله‌ای
 ├── 🗄 بکاپ و گزارش      (super_admin only; padmin:report_backup)
 │    ├── ✅/⬜ ارسال بکاپ و گزارش به @ai_gozaresh_bot   (padmin:rb_toggle → data/report-backup.json)
 │    ├── 📤 ارسال بکاپ همین حالا                         (padmin:rb_send_now → send_now)
 │    └── status line from data/report-backup.status.json (written by the server's backup.py)
 └── Audit / Monitoring

Start/stop notice (bot process only, to every active platform admin):
 «✅ <name_fa> روشن شد.» + startup report (tools ✅/⚠️, counts, 📢 forced join, 🗄 backup)
 ending with «برای مدیریت /start بزنید.»; «⏹ <name_fa> خاموش شد.» on SIGTERM/SIGINT.
```

## Core runtime invariant

Regardless of everything above, whenever content is forwarded into the bot or sent manually,
the bot must deliver it to the workspace's currently selected default channel(s), applying
each destination channel's own configuration (signature, watermark, caption cleanup, Rubika/
Bale/Eitaa relay, queue mode) independently — see REQ-PUB-006 and WF-002.

## UI rule

Every action must define:
- callback/action ID
- required permission
- current workspace requirement
- validation
- success message
- failure message
- cancel/back path
- FSM state if multi-step

URL-only buttons (support link, announcement-channel link) are the one exception: they must
NOT have a callback/FSM path — they open the target URL directly, per REQ-ONB-009.
