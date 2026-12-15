# Owner rules every Telegram bot must have (from its first version)
Three mandatory features for every bot of the owner. New bot → build all three. Any task on an existing bot → audit them and add what is missing. Use the bot's own Persian name (`name_fa` of `deploy/backup.json`, e.g. «ربات رصد»). User texts follow `ui` and `i18n`; settings follow `config-ui`.

## 1 Start/stop notice and automatic restart
Supervisor (bring the bot back by itself after reboot, crash, update or a restart from the panel):
- Docker: `restart: unless-stopped` on every service; `stop_grace_period: 30s` when the stop notice needs it; the help page tells the owner `sudo systemctl enable docker` once.
- systemd: `Restart=always`, `RestartSec=5`, `WantedBy=multi-user.target`, enabled.
- Code update: the `deploy-cicd` job rebuilds/restarts. A "restart" button in the UI = clean exit; the supervisor starts it again.

Messages to every admin/superadmin (never to public users), in this shape:
```
✅ <name_fa> روشن شد.
⚠️ دفعه‌ی قبل ربات ناگهانی خاموش شده بود (قطع برق، کرش یا خاموشی سخت سرور).   ← only when it was
🧾 گزارش راه‌اندازی — <Jalali date> ساعت <Tehran time> · نسخه <version/commit>
🧰 ابزارها و امکانات در دسترس:
• <tool or feature> ✅
• <tool or feature> ⚠️ <why not usable + where in the panel to fix it>
• <live counts: users, channels, queue, …>
📢 عضویت اجباری: <N کانال | خاموش>
🗄 بکاپ به @ai_gozaresh_bot: <روشن | خاموش> (<last backup or «سرور وصل نشده»>)
برای مدیریت /start بزنید.
```
- The last line is exactly `برای مدیریت /start بزنید.` The report is built from real state (configured keys, enabled features, DB counts), never a fixed list.
- Stop: on SIGTERM/SIGINT (docker stop/restart, systemctl, reboot, deploy) send `⏹ <name_fa> خاموش شد.` plus one line (restart, update or server shutdown; "I will tell you when it is back"), before closing the client.
- Unclean stop: a marker file in the data folder is written on start and removed on a clean stop; found on the next start → the ⚠️ line.
- Never block or break start/stop: each send in try/except with a ≤5 s timeout per chat, all chats in parallel, blocked chats skipped and logged. Only the process that owns the bot client sends (not workers/API replicas); one start and one stop notice per process.
- Tests: start text has the name, the tool lines and ends with the /start line; marker → ⚠️ line; a failing send does not raise.
Reference implementation: `domestic-messenger-transfer-bot` → `transferbot/lifecycle.py`.

## 2 Forced-join channels, managed in the admin panel
- Stored in the database/settings file (never `.env`): `[{chat_id, title, link}]`; empty list = off.
- Panel (admins/superadmin only, checked in the handler): list, add (forwarded channel post, `@username`, `-100…` id or link), remove with confirmation, on/off switch for the whole feature. On add validate live: the bot is an admin of the channel (`getChatMember(channel, bot)`), title and an invite link (`exportChatInviteLink`/username). Audit who changed what.
- Check on `/start` and on every user update (middleware/filter) for non-admins: `getChatMember(channel, user)` status `member|administrator|creator` (or `restricted` with `is_member`) passes. Otherwise one message: one URL button per missing channel + `✅ عضو شدم` that re-checks and continues the user's original action. Cache only positive results (≤10 min); never cache "not member".
- A channel the bot can no longer check (removed, not admin) never locks users out: skip it, log, and alert admins once.
- Admins and superadmins always bypass. Admin-only bots still have the panel (empty by default) so the rule is ready when users are added.
- Userbot projects (Telethon/Pyrogram) check through the bot account that talks to users; if users never talk to the bot, keep the panel and say so in the help page.
- Tests: member passes · non-member gets buttons · `✅ عضو شدم` after joining passes · admin bypass · broken channel does not block · add validates admin rights · non-admin cannot edit.

## 3 Backup and report switch (to @ai_gozaresh_bot) in the admin panel
Sending stays in `report-backup` (`backup.py` timer on the host); the bot only owns the switch. Never put the report bot token in the bot, never send backups from the bot itself.
- `deploy/backup.json`: `"panel": ["<data folder>/report-backup.json", …]` (host paths; list both the Docker volume/bind path and the non-Docker path when they differ) and `"panel_ui": "<menu path in the bot>"`. Then `backup.py page` + `check` OK.
- Panel item for the superadmin «🗄 بکاپ و گزارش» with: toggle `✅/⬜ ارسال بکاپ و گزارش به @ai_gozaresh_bot` (default on), `📤 ارسال بکاپ همین حالا`, and a status line.
- The bot writes the file atomically (temp + replace): `{"enabled": bool, "send_now": "<ISO time of the button press>", "updated_by": <telegram id>, "updated_at": "<ISO time>"}`; keep `send_now` when only toggling.
- Status: read `report-backup.status.json` next to it (`checked_at, last_sent_at, last_reason_fa, last_file, ok, error, enabled`). Missing → «سرور هنوز به ربات گزارش وصل نشده» + the help page name. `ok: false` → show `error`.
- Server side: `backup.py install` (re-run once after adding `panel`) also installs `backup-<slug>.path`, so the switch and "send now" act within seconds; off → the timer sends nothing.
- In Docker the data folder must be visible on the host (bind mount or a named volume path listed in `panel`).
- Tests: toggle and "send now" write the right keys atomically · status missing/ok/error rendered · non-superadmin denied.

## Done when
All three present and tested · help pages (restart/stop, admin commands, forced join, backup page, UI structure, index, README) updated · Persian report tells the owner what to do on the server (re-run `backup.py install deploy/backup.json`; `systemctl enable docker` once).
