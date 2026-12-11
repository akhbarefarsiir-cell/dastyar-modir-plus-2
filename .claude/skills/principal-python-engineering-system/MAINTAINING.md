# Maintaining this skill (read only when editing it)

## Why this layout
A skill's SKILL.md body is injected into context whole when the skill triggers; files in `references/` are read only when needed. So SKILL.md holds only the router (loading protocol, 10 rules, level, ROUTING, EVENTS) and every rule lives in exactly one reference file.

## Invariants (run `python validate.py` after every edit)
- SKILL.md: valid YAML frontmatter, `name` = folder name, description ≤ 1024 chars and "pushy" (lists triggers), body ≤ ~6.5 KB.
- Every `references/<id>.md` appears in the ROUTING or EVENTS tables (no orphans); every pointer in backticks exists.
- A rule lives in one place; others point to its id. The 10 universal rules live in SKILL.md only.
- No reference above ~7.5 KB; split by trigger, not by topic.
- Mandatory user rules stay present: help index first and updated with every help change; README summary of help/; backend-structure, UI-structure and uninstall pages; full UI build with per-element verification; configuration through the UI; Persian docs and report; evidence before claims.
- Persian strings (help file names, report headings, uninstall intro) are copied verbatim, never retyped.

## Changing a rule
1 Find the one file that owns the topic (or add a file). 2 Edit only that file. 3 Add/adjust its ROUTING/EVENTS row. 4 Run validate.py. 5 Bump the version below. 6 Edit only in the skill repository (akhbarefarsiir-cell/skills-principal-python-engineering-system); after merge to main the `sync-skill` workflow copies this folder and the CLAUDE.md block to every repository of the owner. Never edit a synced copy in a project repo.

## Evaluation prompts → expected loads
| Prompt | Expected load |
|---|---|
| "The bot crashes with KeyError on /start" | core, debug, testing; at end finish |
| "Build a new Telegram bot for X" | core, ask, type-tg, ui, config-ui, help-rules (+ testing) |
| "Add a button to the admin menu" | ui, i18n |
| "How do I run this on Windows?" | level-1 (+ runtime if Docker exists) |
| "Audit the docs" | docs-contract, help-rules, help-templates |
| "Deploy with GitHub Actions" | deploy, deploy-cicd, stop, runtime, prod-safety; then render.py + check.py |
| "Add a /stats endpoint to my FastAPI service" | core, ask?, testing, type-api; at end finish |
| "The scheduler sometimes runs twice" | core, debug, testing, async |
| "Survive Telegram 429 errors" | type-tg, resilience |
| "Delete all old backups on the server" | stop first, then ask |
| "Send this bot's backups to the report bot" | report-backup, privacy; then backup.py dry-run/page/check |
| "The bot should tell me when it restarts" / "add forced join" | bot-standard, ui |
| "Make it better" | ask |
| An install step failed | recover only |

## Versions
MAJOR = routing or level model changes · MINOR = new file or mode · PATCH = clarification/typo.
- 6.8.0: `backup.py` 1.2.0 `auto`/`discover`: one command per server finds every bot with `deploy/backup.json` (now and every 10 min), installs it and sends its first backup; reports bots without the file; setup reads ai-gozaresh's `server.env` on its own server; generated page has the one-command section; selftest covers it.
- 6.7.0: new `bot-standard` (owner rules for every Telegram bot): start/stop notice with a tool report ending «برای مدیریت /start بزنید.» + Docker/systemd restart policy; forced-join channels managed in the admin panel; backup/report switch in the panel. `backup.py` panel switch (shipped in 1.1.1): optional `panel` switch file (on/off, send now) + `report-backup.status.json` + `backup-<slug>.path` unit; selftest covers it.
- 6.6.1: `deploy-cicd` page from a real migration: branch switch moved to step 2-11 (after the deploy key), warning to create a NEW `DEPLOY_SSH_KEY` instead of updating the old `DEPLOY_SSH_KEY_B64`, step 5 says the script is silent (no Ctrl+C), clearer `old auto-deploy setup found` error row; `check.py` rejects several units in one legacy `systemctl disable`.
- 6.6.0: `report-backup` can post to the central `ai-gozaresh` server (`REPORT_INGEST_URL` + `REPORT_INGEST_TOKEN` in the server env file); the server stores history, alerts on late backups and forwards to Telegram. Down or unset → falls back to sending straight to Telegram. Selftest covers both.
- 6.5.0: new `report-backup`: every server-run bot sends its own backup (settings, users, feature data; secrets masked) to @ai_gozaresh_bot with `assets/report-backup/backup.py` (setup once per server, install per bot, timer sends on install, code update, data change, at least daily); generated help page + check; selftest run by validate.py.
- 6.4.0: approved reference example in `assets/deploy-cicd/reference/` (page, config, deploy job, Persian review guide); every project must match it; validate.py fails if render.py no longer reproduces it.
- 6.3.0: `deploy-cicd` becomes the one fixed auto-deploy standard: `assets/deploy-cicd/render.py` generates the help page + workflow deploy job from `deploy/cicd.json`, `check.py` enforces own-addresses / one command per block / result after every block; forbidden list from the failures in all repositories (appleboy, B64 key without known_hosts, reset --hard, shared keys, SSH output stall, warm-ups in deploy, secrets in workflow, webhook/cron).
- 6.2.0: mandatory "Skill source and sync" rule in SKILL.md; single source repository + automatic `sync-skill` propagation to every repository.
- 6.1.0: new `deploy-cicd` (mandatory project-specific auto-deploy standard learned from a real setup: unique slug names, deploy key + alias first, guarded script, one command per block with its one-line output, secret validation in the workflow, full error table); help page 12 is core for server-deployed projects.
- 6.0.0: split the single 1337-line file into SKILL.md router (~5 KB) + 33 files in references/. Fixed missing `---` frontmatter delimiters; Read tool replaces the awk `sec` helper (works on Windows); merged duplicated sections (level-2+contract+blast → core; gate+checklist+fail+report+pb-anti → finish; help-rules+catalog; cache → perf; pt-api+cn-api → type-api; docker+systemd → runtime; progress+handoff → long-tasks; compose → decide); removed per-section READ/SKIP lines (routing owns them); fixed `.docker-compose.yml` typo; short report form for tiny fixes; validate.py replaces the shell script.
- 5.0.0: unified v3 + v4 + deepseek fragments (recovery protocol, help blueprint 00–24, UI engineering, config-through-UI).

## Learning loop
After each project append to `lessons.md` (next to the project, not here): what was missing, what confused the user, what caused rework, which file should have been loaded but wasn't, which loaded file wasn't needed. Every 5 projects update the routing tables.

## Anti-patterns for this skill
Making it longer instead of sharper · duplicating a rule · adding a rule that cannot be checked · a file nothing routes to · loading files the task doesn't need · copying text between files instead of pointing to ids · skipping versioning.
