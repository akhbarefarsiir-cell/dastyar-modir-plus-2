"""Entrypoint for the confidential backup-notifier bot — a second,
independent process from the product bot (`python -m dastyar.bot.main`).
Run as its own service: `python -m dastyar.backup_notifier.main`.

Needs `BACKUP_BOT_TOKEN` (a different BotFather token from
`TELEGRAM_BOT_TOKEN`) and read access to the same `DATABASE_URL` as the
product bot (for the platform-activity summary in `summary.py`) — it
never writes to that database. See `docs/00_START_HERE.md`'s reading
order and `dastyar/backup_notifier/__init__.py` for what this process is
and is not responsible for.
"""

import asyncio
import datetime
import logging
from pathlib import Path

from dastyar.backup_notifier.bot import build_bot, build_dispatcher
from dastyar.backup_notifier.cycle import run_forever
from dastyar.backup_notifier.state import NotifierState
from dastyar.config import get_settings

logging.basicConfig(level=logging.INFO)
logging.getLogger("aiogram").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)


async def main() -> None:
    settings = get_settings()
    if not settings.backup_bot_token:
        raise RuntimeError("BACKUP_BOT_TOKEN is not set")

    state = NotifierState(Path(settings.backup_notifier_state_file))
    bot = build_bot(settings)
    dispatcher = build_dispatcher(state)
    interval = datetime.timedelta(hours=settings.backup_bot_interval_hours)

    cycle_task = asyncio.create_task(run_forever(bot, state, interval))
    try:
        logger.info("backup_notifier: starting bot polling")
        await dispatcher.start_polling(bot)
    finally:
        cycle_task.cancel()


if __name__ == "__main__":
    asyncio.run(main())
