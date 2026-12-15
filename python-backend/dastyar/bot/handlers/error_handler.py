"""Global aiogram error handler (registered via `dispatcher.errors.register`
in `bot/main.py`). Without this, any unhandled exception inside a handler —
a missing permission, a stale object, a typo'd kwarg — just vanishes:
aiogram's own top-level catch (`Dispatcher._process_update`) logs it and
swallows it, so from the user's side the button simply "does nothing".
That exact failure mode has bitten this bot more than once (e.g. a `t()`
kwarg collision that made a Platform Admin's plan-detail screen silently
dead) — this makes every such failure visible instead, both to the admin
in chat and in the server log.
"""

import logging

from aiogram import Bot
from aiogram.types import ErrorEvent

from dastyar.core.exceptions import ModuleDisabled, NotFound, PermissionDenied, TwoFactorRequired
from dastyar.db.session import SessionLocal

logger = logging.getLogger(__name__)

# Ordered so a subclass match (if any is ever introduced) still resolves to
# the closest applicable message rather than always falling through.
_FRIENDLY_MESSAGES: list[tuple[type[Exception], str]] = [
    (PermissionDenied, "⛔️ شما دسترسی لازم برای این عملیات را ندارید."),
    (TwoFactorRequired, "🔒 ابتدا احراز هویت دومرحله‌ای را کامل کنید، سپس دوباره تلاش کنید."),
    (NotFound, "❌ مورد موردنظر پیدا نشد — ممکن است حذف یا جابه‌جا شده باشد."),
    (ModuleDisabled, "این بخش در حال حاضر غیرفعال است."),
]
_GENERIC_MESSAGE = "⚠️ خطایی پیش آمد. لطفاً دوباره تلاش کنید یا از دکمه‌ی «بازگشت» استفاده کنید."


async def on_dispatcher_error(event: ErrorEvent, bot: Bot) -> bool:
    exc = event.exception
    text = next((msg for exc_type, msg in _FRIENDLY_MESSAGES if isinstance(exc, exc_type)), _GENERIC_MESSAGE)

    logger.error("unhandled error while processing update %s", event.update.update_id, exc_info=exc)

    # A Platform Admin hitting the generic message has no way to report back
    # *what* went wrong — they can't read the server log themselves. Since
    # they already hold elevated access, appending the raw exception is safe
    # (never done for a regular Workspace user) and turns "دوباره امتحان کن،
    # بازم همون خطا میاد" reports into an actionable traceback.
    from_user = (event.update.message or event.update.callback_query).from_user if (event.update.message or event.update.callback_query) else None
    if from_user is not None:
        try:
            async with SessionLocal() as session:
                from dastyar.bot.handlers.platform_admin.common import is_platform_admin

                if await is_platform_admin(session, from_user.id):
                    text = f"{text}\n\n🛠 جزئیات فنی (فقط برای مدیران):\n{type(exc).__name__}: {exc}"
        except Exception:
            logger.exception("failed to check platform-admin status for error detail")

    message = event.update.message or (event.update.callback_query and event.update.callback_query.message)
    if message is not None:
        try:
            await bot.send_message(message.chat.id, text)
        except Exception:
            logger.exception("failed to notify chat about the above error")

    if event.update.callback_query is not None:
        try:
            await event.update.callback_query.answer()
        except Exception:
            pass

    # Mark the update handled — otherwise aiogram re-raises past this point
    # and the exception is logged a second time (harmlessly, but noisily)
    # by its own top-level catch.
    return True
