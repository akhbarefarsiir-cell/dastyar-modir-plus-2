import asyncio
import logging
from urllib.parse import urlsplit

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.client.telegram import TelegramAPIServer
from aiogram.enums import ParseMode

from dastyar.bot.handlers import admins, auto_publish, channel_cleanup_rules, channel_font, channel_settings, channels, force_subscription, formatting_rules, help as help_handlers, instagram_content, internal_messengers, onboarding, published_messages, queue_reports, settings, start, subscription, transfer_bots, watermark
from dastyar.bot.handlers.error_handler import on_dispatcher_error
from dastyar.bot.handlers.platform_admin import admins as padmin_admins
from dastyar.bot.handlers.platform_admin import bot_status as padmin_bot_status
from dastyar.bot.handlers.platform_admin import common as padmin_common
from dastyar.bot.handlers.platform_admin import dashboard as padmin_dashboard
from dastyar.bot.handlers.platform_admin import force_subscription as padmin_force_sub
from dastyar.bot.handlers.platform_admin import modules as padmin_modules
from dastyar.bot.handlers.platform_admin import payments as padmin_payments
from dastyar.bot.handlers.platform_admin import plans as padmin_plans
from dastyar.bot.handlers.platform_admin import report_backup as padmin_report_backup
from dastyar.bot.handlers.platform_admin import security as padmin_security
from dastyar.bot.handlers.platform_admin import user_defaults as padmin_user_defaults
from dastyar.bot.handlers.platform_admin import users as padmin_users
from dastyar.bot import lifecycle
from dastyar.bot.message_tracking import delete_previous_message_middleware
from dastyar.bot.middlewares import CallbackAnswerMiddleware, DbSessionMiddleware, ForceSubscriptionMiddleware, MaintenanceModeMiddleware, RateLimitMiddleware
from dastyar.bot.session_state import build_storage
from dastyar.bootstrap import bootstrap
from dastyar.config import get_settings
from dastyar.db.session import SessionLocal

logging.basicConfig(level=logging.INFO)
logging.getLogger("aiogram").setLevel(logging.WARNING)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)


async def build_dispatcher() -> Dispatcher:
    dispatcher = Dispatcher(storage=await build_storage())
    # Without this, any unhandled exception inside a handler just vanishes
    # (aiogram's own top-level catch logs it and swallows it) — see
    # error_handler.py's module docstring.
    dispatcher.errors.register(on_dispatcher_error)
    dispatcher.update.middleware(DbSessionMiddleware())
    dispatcher.callback_query.outer_middleware(CallbackAnswerMiddleware())
    # Anti-spam/anti-flood (section 53): registered as an *inner* middleware
    # so it only runs once a handler's filters already matched — it then
    # blocks the actual handler call for anyone over the configured
    # bot_command rate limit, on every message and every button tap.
    dispatcher.message.middleware(RateLimitMiddleware())
    dispatcher.callback_query.middleware(RateLimitMiddleware())
    # پنل ادمین → 🚦 وضعیت ربات → حالت تعمیر: blocks regular users (never
    # Platform Admins) while maintenance is active — same inner-middleware
    # slot as RateLimitMiddleware, checked right after it.
    dispatcher.message.middleware(MaintenanceModeMiddleware())
    dispatcher.callback_query.middleware(MaintenanceModeMiddleware())
    # Mandatory Membership gate (sections 13-18): every request, not just
    # `/start` — same inner-middleware slot, checked right after maintenance
    # mode so a maintenance block doesn't also show the join-channel screen.
    dispatcher.message.middleware(ForceSubscriptionMiddleware())
    dispatcher.callback_query.middleware(ForceSubscriptionMiddleware())

    # Platform Administration routers first — `/admin` and `padmin:*`
    # callbacks are namespaced separately from the Workspace UI (section 6).
    dispatcher.include_router(padmin_common.router)
    dispatcher.include_router(padmin_dashboard.router)
    dispatcher.include_router(padmin_admins.router)
    dispatcher.include_router(padmin_bot_status.router)
    dispatcher.include_router(padmin_force_sub.router)
    dispatcher.include_router(padmin_modules.router)
    dispatcher.include_router(padmin_payments.router)
    dispatcher.include_router(padmin_plans.router)
    dispatcher.include_router(padmin_report_backup.router)
    dispatcher.include_router(padmin_security.router)
    dispatcher.include_router(padmin_user_defaults.router)
    dispatcher.include_router(padmin_users.router)

    dispatcher.include_router(force_subscription.router)
    dispatcher.include_router(start.router)
    dispatcher.include_router(onboarding.router)
    dispatcher.include_router(help_handlers.router)
    dispatcher.include_router(channels.router)
    dispatcher.include_router(channel_settings.router)
    dispatcher.include_router(formatting_rules.router)
    dispatcher.include_router(watermark.router)
    dispatcher.include_router(instagram_content.router)
    dispatcher.include_router(channel_font.router)
    dispatcher.include_router(channel_cleanup_rules.router)
    dispatcher.include_router(queue_reports.router)
    dispatcher.include_router(published_messages.router)
    dispatcher.include_router(admins.router)
    dispatcher.include_router(subscription.router)
    dispatcher.include_router(internal_messengers.router)
    dispatcher.include_router(transfer_bots.router)
    dispatcher.include_router(settings.router)
    # Ambient "just send it" publishing must be LAST: its handler has no
    # filter at all and would otherwise swallow messages meant for every
    # FSM wizard and menu button registered above it.
    dispatcher.include_router(auto_publish.router)
    return dispatcher


def register_lifecycle(dispatcher: Dispatcher) -> None:
    """«✅ ... روشن شد.» on start, «⏹ ... خاموش شد.» on SIGTERM/SIGINT to
    every platform admin (bot/lifecycle.py). Only this process registers
    it — the API, the arq worker and backup_notifier never do. aiogram runs
    shutdown handlers before it closes the bot session, so the stop notice
    still goes out."""

    async def on_startup(bot: Bot) -> None:
        await lifecycle.announce_start(bot, SessionLocal)

    async def on_shutdown(bot: Bot) -> None:
        await lifecycle.announce_stop(bot, SessionLocal)

    dispatcher.startup.register(on_startup)
    dispatcher.shutdown.register(on_shutdown)


def _validate_proxy_url(url: str) -> None:
    """A malformed TELEGRAM_PROXY_URL (most commonly: the .env example's
    literal `host:port` left un-replaced) used to crash on startup with a
    raw `python_socks` traceback pointing nowhere near `.env` — this turns
    that into a message that says exactly what's wrong and how to fix it,
    per the standing ask that any connection problem tell the user how to
    resolve it rather than just fail.
    """
    parts = urlsplit(url)
    try:
        port = parts.port
    except ValueError:
        port = None
    if parts.scheme not in ("http", "https") or not parts.hostname or not port:
        raise RuntimeError(
            f"TELEGRAM_PROXY_URL در فایل .env مقدار نامعتبر دارد: '{url}'\n"
            "باید به شکل http://user:pass@1.2.3.4:8080 باشد، با آدرس و پورت واقعی پروکسی خودتان "
            "(نه همان متن نمونه‌ی داخل .env.example) — اگر پروکسی ندارید و از VPN استفاده می‌کنید، "
            "این خط را در .env کاملاً خالی بگذارید: TELEGRAM_PROXY_URL="
        )


async def main() -> None:
    settings_ = get_settings()
    if not settings_.telegram_bot_token:
        raise RuntimeError("TELEGRAM_BOT_TOKEN is not set")
    if settings_.telegram_proxy_url:
        _validate_proxy_url(settings_.telegram_proxy_url)

    async with SessionLocal() as session:
        await bootstrap(session)

    # TELEGRAM_API_BASE_URL (settings.py) points aiogram's own Bot API
    # calls at a self-hosted Local Bot API Server instead of the public
    # api.telegram.org, when set — see the setting's docstring for why
    # (raises the 20MB download cap the public API enforces on bots).
    api_server = TelegramAPIServer.from_base(settings_.telegram_api_base_url)
    # TELEGRAM_PROXY_URL (settings.py) routes the bot's own connection to
    # api.telegram.org through an http(s) proxy — needed anywhere Telegram
    # is blocked/filtered at the network level (e.g. `getaddrinfo failed` /
    # DNS resolution failures for api.telegram.org are that, not a bug).
    bot_session = AiohttpSession(api=api_server, proxy=settings_.telegram_proxy_url or None)
    bot = Bot(token=settings_.telegram_bot_token, session=bot_session, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    # Only the newest bot screen stays visible in a chat — see
    # message_tracking.py's own docstring for why this is safe to register
    # globally (it never touches actual published channel content).
    bot.session.middleware.register(delete_previous_message_middleware)
    dispatcher = await build_dispatcher()
    register_lifecycle(dispatcher)

    logger.info("starting bot polling")
    await dispatcher.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
