# Configuration and setup through the UI
Goal: after first start, a user or superadmin can enter, view (masked), change and validate every configuration value and dynamic data file through the product's own interface, and finish installation without a server login, hand-edited files or manual restarts.

## 1 Minimal bootstrap, everything else in the UI
Outside the UI keep only what is needed to start (Telegram bot: bot token + first superadmin ID via .env/environment). Everything else (channels, rules, feature flags, API keys, texts, schedules, limits, admin lists) is UI-configurable.
First-run setup wizard: remaining required values in order, each validated, progress shown ("step 3 of 7"), completion reported, resumable if half-finished.
Inventory every field of config.py and every dynamic data file (e.g. channels.json, content_rules.json, feature_flags.json): UI location, type, allowed values, default, secret or not, restart needed or not.

## 2 Safe editing rules
- Access: only superadmin (or a role the user defines), checked in the handler.
- Secrets: shown masked (e.g. last 4 chars), never logged, never echoed back, never in git; delete the user's message containing the secret when the platform allows and say it is stored safely; warn that chat history may keep it.
- Validate before saving: type, range, format, plus live checks (token valid, channel accessible, path writable, API key accepted); reject with a plain-language reason.
- Confirm and preview: old → new (masked for secrets); confirmation for risky changes.
- Atomic and reversible: write to a temp file, validate, replace; timestamped backup of the previous version; "undo / restore previous" in the UI.
- Apply without a server login: hot-reload when safe; otherwise say a restart is needed and perform it from the UI (clean exit; Docker/systemd/NSSM restart policy brings it back); verify after restart and report.
- Audit trail: who changed which key and when (never the secret value), viewable by the superadmin.
- Import/export: export non-secret config; import with validation (server migration).
- Concurrent edits: last-write-wins only as a conscious, documented choice. Malformed or hand-edited files: detect, report, fall back to the last good backup.

## 3 Complete installation from the UI
README/install pages describe only the bootstrap steps on the server; after the bot answers, "continue setup in the bot" is the next step. A health/status screen shows what is configured, missing or failing, with a next action for each.
Verify the whole path on a clean state: fresh install → bootstrap values only → complete setup through the UI → feature works. If not runnable, report "not verified" with exact manual steps.

## 4 Docs and verification
Update in the same change: config page (which fields are bootstrap vs UI, and where), admin-commands page, UI-structure page, dynamic-data page, index, README.
Add every config screen and wizard step to the UI verification table (`ui`): invalid input, cancelled edit, undo, restart-needed changes, permission denial for non-superadmins.
Be honest about limits: values needed before the UI can run (bot token, first superadmin) cannot be set from the UI; say so in the docs.
