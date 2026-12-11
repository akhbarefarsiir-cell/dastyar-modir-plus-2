# Backup to the report bot (@ai_gozaresh_bot) — the one fixed standard
Mandatory for every bot/app of the owner that runs on a server. Each one sends its own separate backup (settings, users, feature data) labelled with its name, server, Jalali date + Tehran time, reason and git commit to the shared Telegram bot «ربات هوشمند گزارش و بکاپ» (@ai_gozaresh_bot). Never write a per-project backup sender: use `assets/report-backup/backup.py` (stdlib only, synced with this skill).

## 1 How (the only allowed way)
1. Inspect where the project keeps data: SQLite/PostgreSQL (`DATABASE_URL`, `DB_PATH`), JSON/state files the bot writes at runtime (usually git-ignored), `.env`/`config.py`, side services (e.g. a bridge). Never invent a path: take it from config code, `.gitignore`, install pages, compose volumes.
2. Write `deploy/backup.json` (schema + field notes: `assets/report-backup/example-backup.json`). `slug` and `project_dir` are the same as `deploy/cicd.json`. Include only data, never the whole folder (code is in git). Big media/cache/model folders go to `exclude`.
3. From the project root: `python .claude/skills/principal-python-engineering-system/assets/report-backup/backup.py dry-run deploy/backup.json` — check the file list, masking and caption.
4. `backup.py page deploy/backup.json` writes the help page (next free help number; existing projects keep their numbers); then add it to the help index + README row and link it from the backup/restore page (`help-rules`).
5. `backup.py check deploy/backup.json` must print `OK` (page generated, one command per block, result after each block, index lists it).
6. Tell the user what to do on the server, in Persian. Default: once per server `sudo python3 <SKILL_REL> auto` (nothing per bot; it finds every bot with `deploy/backup.json` now and every 10 min later, first backup at once; on the ai-gozaresh server it asks nothing). Manual alternative: once per server `setup` (report bot token from @BotFather + Start the bot; type the numeric chat id from @userinfobot, because Enter/auto-detect fails while the ai-gozaresh service runs on that server), then per bot `install`. Never ask for the token in chat; if a token shows up in pasted output, tell the user to `/revoke` it in @BotFather and update it wherever it is used.
7. The sync workflow regenerates this page in every repository that has `deploy/backup.json` whenever backup.py changes; after a manual copy run `page` yourself.
To change the standard: edit backup.py in the skill repository only, run `assets/report-backup/selftest.py`, bump the version; the sync workflow re-runs `page` in every project.

## 2 What it does (do not re-decide)
- Credentials live only on the server in `/etc/ai-gozaresh/report-bot.env` (root, 600): `REPORT_BOT_TOKEN`, `REPORT_CHAT_ID`, optional `REPORT_BACKUP_PASSPHRASE` (openssl AES-256), `REPORT_TELEGRAM_API` (other Bot API URL). One setup serves every bot on that server. Never in git, project `.env`, GitHub secrets or the deploy workflow.
- `install` (root) writes `backup-<slug>.service` + `.timer` and sends the first backup at once (reason: install/activation).
- The timer runs `send` every `timer_minutes`; it sends only when the git commit changed (update/deploy), the data changed, or `max_age_hours` passed. Same content → nothing sent.
- Archive `<slug>_<YYYY-MM-DD_HH-MM>_<reason>.tar.gz`: `manifest.json` (bot, repo, host, folder, times, commit, file list with sha256, missing, errors) + `files/` mirroring project paths. SQLite copied with the online backup API (consistent while the bot runs); PostgreSQL with `pg_dump` (host) or `docker compose exec`.
- Secrets masked by default (`***`): secret-named keys in `.env`/JSON/`config.py`/ini/yaml, passwords inside URLs, secret-named SQLite and PostgreSQL (COPY) columns, SQLite key/value rows and JSON values (then VACUUM), and `*.session`, keys, cookies, `auth/` excluded. `"secrets": "include"` only on the owner's explicit written request; the page then warns and recommends encryption.
- Optional central server (repo `akhbarefarsiir-cell/ai-gozaresh`): add `REPORT_INGEST_URL` (HTTPS) and `REPORT_INGEST_TOKEN` to the same env file; archives are then posted there (history, late-backup alert, `/status`, `/last`), and the server forwards them to Telegram. If it is down, the tool sends straight to Telegram when the bot token + chat are set. Nothing changes in `deploy/backup.json`.
- `auto` (v1.2.0): setup if needed (reads `/etc/ai-gozaresh/server.env` on the ai-gozaresh server: token, owner chat, local ingest), copies the newest backup.py found to `/usr/local/lib/ai-gozaresh/backup.py`, installs `backup-autodiscover.timer` (`discover` every 10 min, scans /root /opt /srv /home /var/www, 3 levels). New bot → its timer + first backup + one Telegram line; a folder with the skill but no `deploy/backup.json` is reported once. `remove` keeps a bot out of discovery; `install` brings it back. Only root-owned, not group/other-writable `backup.json`/`backup.py` are used automatically (root runs them). A Telegram token alone can never back a bot up: the data is on its server.
- Over 45 MB → sent in parts; send failure → kept in `/var/lib/ai-gozaresh/<slug>/` (last 3) and retried on the next run; never prints the token.

## 3 Forbidden
- Hard-coding the report bot token or chat id anywhere in a repository; passing it through CI/CD.
- Sending the whole project folder, `.git`, venv or session files by default.
- A second sender/scheduler for the same data (cron, a bot thread, a polling backup bot) next to the timer; an existing project-specific backup bot stays only if the owner wants it, documented as separate.
- Hand-editing the generated page; skipping `check`.

## 4 Done when
`dry-run` lists the expected data with secrets masked · `check` prints `OK` · page in the help index and README · Persian report tells the user the two server commands and that the first backup arrives right after `install`.
