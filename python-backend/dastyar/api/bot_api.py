"""Telegram webhook receiver (section 51's `bot_api`). Only reachable with
the correct `X-Telegram-Bot-Api-Secret-Token` header — Telegram sets this
automatically once `setWebhook` was called with `secret_token`
(`integrations/telegram_api.py::set_webhook`). Polling mode
(`dastyar/bot/main.py`) is the default for local/dev; this endpoint is for
a production deployment that prefers webhooks.
"""

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.types import Update
from fastapi import APIRouter, Header, HTTPException, Request, status

from dastyar.config import get_settings
from dastyar.config.settings import INSECURE_SECRET_VALUES

router = APIRouter(prefix="/bot", tags=["bot"])

_bot: Bot | None = None
_dispatcher: Dispatcher | None = None


async def _get_bot_and_dispatcher() -> tuple[Bot, Dispatcher]:
    global _bot, _dispatcher
    if _bot is None:
        from dastyar.bot.main import build_dispatcher

        settings = get_settings()
        _bot = Bot(token=settings.telegram_bot_token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
        _dispatcher = await build_dispatcher()
    return _bot, _dispatcher


@router.post("/webhook")
async def telegram_webhook(request: Request, x_telegram_bot_api_secret_token: str | None = Header(default=None)) -> dict:
    settings = get_settings()
    # Polling mode (the default) leaves the webhook unconfigured — and the
    # sample secret is public in this repo — so accepting updates here
    # would let anyone post a fake Update "from" any user, admins included.
    if not settings.telegram_webhook_public_url or settings.telegram_webhook_secret in INSECURE_SECRET_VALUES:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "webhook mode is not enabled")
    if x_telegram_bot_api_secret_token != settings.telegram_webhook_secret:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid secret token")

    bot, dispatcher = await _get_bot_and_dispatcher()
    update = Update.model_validate(await request.json(), context={"bot": bot})
    await dispatcher.feed_update(bot, update)
    return {"ok": True}
