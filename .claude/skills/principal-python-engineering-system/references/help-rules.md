# Help folder — rules and page catalog
Every project gets a numbered `help/` folder in the user's language (Persian by default), with files named `NN-title.md` exactly as in the catalog below (the catalog is the single source of names and numbers). The folder is a guided journey: index → start → install → side services → daily operation → reference → security and end. Every operational page follows `docs-contract` + the `level-1` step format, with exact commands.

## Non-negotiable
1. The index (catalog row 00) is always the first file. Title: "راهنمای کامل نصب و اجرا — فهرست". Contents: install-method choice table (Windows/Linux × Docker/no Docker), "I want to…" quick-route table, a table of every help page grouped by part (file name + one-line subject), and after any rename/renumber an old-to-new number table.
2. Every change inside help/ (add, delete, rename, renumber, subject change) MUST be recorded in 00-index in the same change. A page missing from the index, or an index row without a file, is documentation drift and blocks completion.
3. README.md always has a short summary of help/ and its reading order, linking to the index. Update it whenever the index changes.
4. A backend project-structure page is always present (NN-ساختار-پروژه.md): every file/folder + role, dependencies between files, entry points, data flow, background workers/schedulers, config + dynamic data files, external services.
5. A UI-structure page is always present (NN-ساختار-رابط-کاربری.md): what the user touches — menus, screens/pages, commands, buttons, navigation paths, what each action leads to, admin vs ordinary-user views (Telegram: commands, inline keyboards, callback flows, admin panel, permission levels). Consistent with the backend page.
6. An uninstall page is always present (NN-حذف-نرم‌افزار-Uninstall.md) — template in `help-templates`; cover each supported install method + side services.
7. Core pages always; conditional pages only when the project truly has the feature (Docker, systemd, CI/CD, side services, admin panel…). Never invent a feature to fill a page. Keep numbers contiguous when a page is left out; update the index.
8. Inspect the repository first. Every command, path, menu and button name in docs is verified against the repository, never guessed.

## Consistency
- Glossary terms live only in the FAQ/glossary page; other pages link to it.
- Screenshots live in help/assets/; update them when the UI changes.
- Refer to pages by role (index, config page, UI-structure page…), not by number, in rules and cross-links that must survive renumbering.
- After any change inside help/: ☐ index updated in the same change · ☐ README summary updated · ☐ related pages updated · ☐ screenshots updated if the UI changed.

## Page catalog (00–24)
| No. | File | Type | Must contain |
|---|---|---|---|
| 00 | 00-فهرست.md | core | the index (see help-rules rules 1–2, help-templates) |
| 01 | 01-دسترسی-به-گیت‌هاب-بدون-یوزرنیم-پسورد.md | core | Every way to get the code: local machine, SSH Deploy Key (recommended; correct command order so repo not cloned twice), Personal Access Token, ZIP download; works for users who log into GitHub through Google and have no GitHub password |
| 02 | 02-پرکردن-config.md | core | Every config field: where value comes from, example, what breaks if wrong; bootstrap (server) vs set in UI (`config-ui`) |
| 03 | 03-نصب-با-داکر-روی-ویندوز.md | cond. | Full Docker install on Windows, zero to running, own troubleshooting table |
| 04 | 04-نصب-با-داکر-روی-سرور-لینوکسی.md | cond. | Same for a Linux server/VPS |
| 05 | 05-نصب-بدون-داکر-ویندوز.md | cond. | Python + system tools (e.g. ffmpeg) + NSSM service, own troubleshooting table |
| 06 | 06-نصب-بدون-داکر-سرور-لینوکسی.md | cond. | Python + venv + systemd, own troubleshooting table |
| 07 | 07-نصب-و-اجرای-<side-service>.md | cond. | One page per side service (e.g. whatsapp_router), all supported install methods |
| 08 | 08-ربات-پیک-بکاپ.md | cond. | Separate backup/courier bot if present: install, config, systemd, troubleshooting |
| 09 | 09-راه‌اندازیِ‌مجدد-و-توقفِ-ربات.md | core | Restart/stop/start for each method (Docker, NSSM, systemd), own troubleshooting table |
| 10 | 10-لاگ-و-بررسی-سلامت.md | core | Where logs are, how to read/follow them, how to confirm app really works (health check, a real bot reply) |
| 11 | 11-بروزرسانی-ربات.md | core | Update after each code change (Git or ZIP); rollback |
| 12 | 12-استقرارِ-خودکار-CI-CD.md | core (every server-deployed project) | Generated, never hand-written: `deploy-cicd` (deploy/cicd.json → render.py → check.py OK). An existing project keeps its current file name/number |
| 13 | 13-بکاپ-و-بازیابی.md | core | What to back up (config, session, dynamic data), how, schedule, restore and verify; links the generated report-bot backup page (`report-backup`, own file at the next free number) |
| 14 | 14-دستورات-مدیریتی.md | cond. | Admin/superadmin panel, sections, permission levels, read-only commands |
| 15 | 15-راهنمای-کاربران-عمومی.md | cond. | Guide for ordinary users (not admins), practical tips |
| 16 | 16-امکانات-کامل.md | core | Detailed technical description of every feature |
| 17 | 17-ساختار-پروژه.md | core | Backend structure page (help-rules rule 4) |
| 18 | 18-ساختار-رابط-کاربری.md | core | UI-structure page (help-rules rule 5) |
| 19 | 19-داده‌های-پویا.md | cond. | Every dynamic data/config JSON file: each field with an example |
| 20 | 20-نکات-امنیتی.md | core | Secret handling (tokens, SSH keys), session files, access model, server hardening advice |
| 21 | 21-عیب‌یابی-جامع.md | core | One-page table of all common errors: symptom → cause → fix → page link |
| 22 | 22-انتقال-به-سرور-جدید.md | core | Move to another machine without losing data or session |
| 23 | 23-حذف-نرم‌افزار-Uninstall.md | core | Uninstall page (help-rules rule 6) |
| 24 | 24-پرسش‌های-متداول-و-واژه‌نامه.md | core | FAQ + plain-language glossary (Docker, SSH, systemd, NSSM, token…) |

Part grouping for the index: 1 get code and configure (01–02) · 2 install (03–06) · 3 side services (07–08) · 4 daily operation (09–15) · 5 technical reference (16–19) · 6 security, troubleshooting, migration, uninstall, FAQ (20–24).
