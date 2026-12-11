# User Interface Engineering
Every project a human uses (Telegram/WhatsApp bot, web app, desktop, CLI, admin panel) has a UI, and it is part of the product. Design it, build it completely, verify it for real, measure it. A project is NOT finished while its interface is unplanned, partly built, or untested. (Backend-only libraries: skip this file.)

## 1 Plan before building
- List every audience (ordinary user, admin, superadmin, guest) and what each may see/do.
- UI inventory: every command, menu, button, screen/page, form, message template and notification — purpose, who can use it, what it leads to.
- Navigation map (start → menus → actions → result → way back). Every path has back/cancel/home.
- Write the text of every message in the user's language (Persian by default), including errors, empty states, confirmations, progress.

## 2 Build completely
- No placeholder buttons, dead menu entries, do-nothing handlers or "coming soon" text unless requested.
- Consistent naming, order, wording, icons; one action per button; short labels.
- Permission checks in the handler/server, not only by hiding buttons.
- Feedback for every action: acknowledgement, progress for slow work, success or a readable error with a next step.
- Persian/RTL: check direction, numbers, mixed English terms, message layout (`i18n`).
- Destructive actions (delete, reset, broadcast) need explicit confirmation.
- Telegram limits: callback_data size, message length, keyboard size, rate limits, edit-vs-send, expired or double-pressed buttons.

## 3 Verify every element
Fill a table from real runs: | UI element | Who can use it | Expected result | How it was checked | Result |
Check: every command/button triggers the right handler and result · every navigation path including back/cancel/home · permissions (unauthorized users refused with a clear message) · empty states, invalid input, very long input, repeated/double-pressed and expired buttons, interrupted flows, restart mid-flow · error messages a non-technical user understands · the interface matches the UI-structure help page (fix whichever side is wrong).
Strongest available method: handler/simulated-update tests, browser automation for web UIs, a real run. An element that could not be exercised is listed "not verified" with exact manual steps.

## 4 Measure efficiency
Response time of each main action · external API calls per action (flag slow/rate-limited) · taps/steps for the most common tasks (simplify if excessive) · behavior under realistic load for broadcast/scheduler/bulk actions. Report measured numbers; never call an estimate a measurement.

## 5 Keep docs in sync
Any UI change (command, button, menu, text, permission) updates in the same change: UI-structure page, user guide, admin guide when affected, help index if pages changed, README if the overview changed (`help-rules`).
