"""The recurring "build zip, write summary, send to both admins" cycle.

Runs inside the same process as the bot's polling loop (see `main.py`), on
its own asyncio task, waking up every `CHECK_INTERVAL` to check whether a
send is due — much finer-grained than the 12h interval itself, so a send
that becomes due (both admins now subscribed, or 12h elapsed) happens
close to that moment rather than waiting for some fixed clock time.

Failure handling: a failure while building the zip or the summary is
never marked as "sent" — the next tick (at most `CHECK_INTERVAL` later)
retries the whole thing from scratch. A failure sending to one specific
admin (e.g. they blocked the bot) is logged and skipped, but does NOT
block delivery to the other admin, and the cycle still marks itself as
sent — a permanently-unreachable recipient must not turn into an
every-few-minutes retry loop forever.
"""

from __future__ import annotations

import asyncio
import datetime
import logging
import tempfile
from pathlib import Path

from aiogram import Bot
from aiogram.types import FSInputFile

from dastyar.backup_notifier.archive import build_backup_zip
from dastyar.backup_notifier.security import ALLOWED_TELEGRAM_USER_IDS
from dastyar.backup_notifier.state import NotifierState
from dastyar.backup_notifier.summary import build_summary_text
from dastyar.db.session import SessionLocal
from dastyar.services.changelog_service import REPO_ROOT, format_jalali

logger = logging.getLogger(__name__)

CHECK_INTERVAL = datetime.timedelta(minutes=5)


def _utcnow() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


async def run_cycle_once(bot: Bot, state: NotifierState, interval: datetime.timedelta) -> None:
    if not state.quorum_reached(len(ALLOWED_TELEGRAM_USER_IDS)):
        return
    if not state.is_due(interval):
        return

    since = state.window_start()
    until = _utcnow()

    with tempfile.TemporaryDirectory(prefix="dastyar-backup-") as tmp_dir:
        zip_path = Path(tmp_dir) / f"dastyar-modir-{until.strftime('%Y%m%dT%H%M%SZ')}.zip"
        try:
            build_backup_zip(REPO_ROOT, zip_path)
            async with SessionLocal() as session:
                summary = await build_summary_text(session, since, until)
        except Exception:
            logger.exception("backup_notifier: failed to prepare backup — will retry next tick")
            return

        caption = f"📦 بکاپ دستیار مدیر — {format_jalali(until)}\n\n{summary}"
        # Telegram captions are capped at 1024 chars; anything longer must
        # go as a follow-up message instead of failing the whole send.
        caption_for_document = caption if len(caption) <= 1024 else "📦 بکاپ دستیار مدیر — خلاصه در پیام بعدی 👇"

        sent_to_anyone = False
        for chat_id in state.active_chat_ids():
            try:
                await bot.send_document(chat_id, FSInputFile(zip_path), caption=caption_for_document)
                if len(caption) > 1024:
                    await bot.send_message(chat_id, caption)
                sent_to_anyone = True
            except Exception:
                logger.exception("backup_notifier: failed to send backup to chat_id=%s", chat_id)

    if sent_to_anyone:
        await state.mark_sent(until)


async def run_forever(bot: Bot, state: NotifierState, interval: datetime.timedelta) -> None:
    while True:
        try:
            await run_cycle_once(bot, state, interval)
        except Exception:
            logger.exception("backup_notifier: unexpected error in backup cycle")
        await asyncio.sleep(CHECK_INTERVAL.total_seconds())
