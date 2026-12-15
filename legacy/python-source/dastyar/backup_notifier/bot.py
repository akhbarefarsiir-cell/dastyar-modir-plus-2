"""aiogram wiring for the backup-notifier bot.

Exactly one visible behavior: `/start` from one of the two allowed super
admins (`security.is_allowed`) registers them as a backup recipient and
sends a private confirmation. Everything else — `/start` from anyone
else, any other command, any plain message, from allowed admins too — is
silently dropped by the catch-all handler at the bottom. No error, no
"access denied", nothing: per the confidentiality requirement, this bot
must not behave observably differently for an unauthorized user in any
way that would reveal it exists or does anything.
"""

from __future__ import annotations

import logging

from aiogram import Bot, Dispatcher, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.client.telegram import TelegramAPIServer
from aiogram.enums import ParseMode
from aiogram.filters import CommandStart
from aiogram.types import Message

from dastyar.backup_notifier.security import is_allowed
from dastyar.backup_notifier.state import NotifierState
from dastyar.config import Settings

logger = logging.getLogger(__name__)

_CONFIRMATION_TEXT = (
    "✅ شما به‌عنوان یکی از مدیران ارشد این سیستم شناسایی و ثبت شدید.\n\n"
    "از این پس، به محض این‌که هر دو مدیر ارشد این ربات را استارت کرده باشند، "
    "هر ۱۲ ساعت یک‌بار یک فایل بکاپ برایتان ارسال می‌شود."
)


def build_bot(settings: Settings) -> Bot:
    api_server = TelegramAPIServer.from_base(settings.telegram_api_base_url)
    session = AiohttpSession(api=api_server, proxy=settings.telegram_proxy_url or None)
    return Bot(token=settings.backup_bot_token, session=session, default=DefaultBotProperties(parse_mode=ParseMode.HTML))


async def handle_start(message: Message, notifier_state: NotifierState) -> None:
    sender_id = message.from_user.id if message.from_user else None
    if not is_allowed(sender_id):
        return
    is_new = await notifier_state.register(sender_id, message.chat.id)
    if is_new:
        logger.info("backup_notifier: registered subscriber telegram_user_id=%s", sender_id)
    await message.answer(_CONFIRMATION_TEXT)


async def drop_everything_else(message: Message) -> None:
    return


def build_dispatcher(state: NotifierState) -> Dispatcher:
    dispatcher = Dispatcher()
    # aiogram injects workflow_data entries into a handler as keyword
    # arguments matching its parameter names — same DI pattern the product
    # bot uses for `session` (dastyar/bot/middlewares.py's
    # DbSessionMiddleware). NOT named "state": aiogram's own FSM middleware
    # already reserves that exact parameter name for injecting an
    # `FSMContext`, and silently wins over workflow_data — confirmed by
    # hand (a real `AttributeError: 'FSMContext' object has no attribute
    # 'register'` before this was renamed), not just a guess.
    dispatcher["notifier_state"] = state
    router = Router()
    router.message.register(handle_start, CommandStart())
    router.message.register(drop_everything_else)
    dispatcher.include_router(router)
    return dispatcher
