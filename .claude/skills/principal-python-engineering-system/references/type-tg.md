# Project type: Telegram bot
Inspect: Bot API configuration · polling vs webhook · commands · callback queries · message handlers · state management · permissions · admin authorization · forced subscription · channel access · Telegram rate limits · retries/timeouts · duplicate updates · idempotency · file/media handling · background workers · scheduler/queue · graceful shutdown · external API dependencies · full UI inventory, keyboards, callback flows (`ui`).

For every long-running action answer: what if the process restarts? what if Telegram fails? what if the same update is processed twice? what if a worker dies halfway? (`resilience`, `async`).

Mandatory owner features (start/stop notice, forced-join panel, backup switch): `bot-standard`.

Help pages must also cover BotFather/token creation, polling vs webhook, admin/superadmin model, forced subscription and channel access, restart/failure/duplicate behavior (`help-templates`).
