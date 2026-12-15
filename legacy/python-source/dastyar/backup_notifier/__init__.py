"""A second, fully separate Telegram bot: a confidential backup courier.

This package is deliberately isolated from `dastyar/bot/` (the product
bot). It uses its own bot token (`BACKUP_BOT_TOKEN`), talks to exactly two
hard-coded Telegram user IDs (`security.ALLOWED_TELEGRAM_USER_IDS`), and
its only job is: once both of them have sent it `/start`, mail them a zip
of the ENTIRE project directory (see `archive.py` — no exclusions, `.env`
included, by explicit owner decision) every `BACKUP_BOT_INTERVAL_HOURS`
hours, with a caption summarizing what happened on the platform since the
last one. It never reads or writes any product/tenant data — read-only
aggregate counts for the summary are the only thing it touches in the
main database.
"""
