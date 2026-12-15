import logging
from collections.abc import Awaitable, Callable
from typing import Any

from aiogram import BaseMiddleware
from aiogram.exceptions import TelegramBadRequest
from aiogram.types import CallbackQuery, Message, TelegramObject

from dastyar.core.exceptions import RateLimited
from dastyar.db.session import SessionLocal
from dastyar.i18n import t
from dastyar.services import bot_status_service, rate_limit_service, workspace_service

logger = logging.getLogger(__name__)


class DbSessionMiddleware(BaseMiddleware):
    """One AsyncSession per Update, committed on success / rolled back on
    exception — the Bot-layer equivalent of `session_scope()` used by
    workers. Every handler receives it as the `session` kwarg.
    """

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: dict[str, Any],
    ) -> Any:
        async with SessionLocal() as session:
            data["session"] = session
            try:
                result = await handler(event, data)
                await session.commit()
                return result
            except Exception:
                await session.rollback()
                raise


class RateLimitMiddleware(BaseMiddleware):
    """Anti-spam/anti-flood guard (section 53's "bot_command" bucket).
    Registered as an inner middleware on `dispatcher.message`/
    `dispatcher.callback_query` (bot/main.py), so it only runs once a
    handler's filters already matched — it then blocks the handler call
    itself for whoever is over GlobalSetting `rate_limit_defaults.
    bot_command` for their Telegram user id, instead of letting every
    command/button tap reach a real handler (DB writes, Telegram API
    calls, ...) unthrottled. `notify_once=True` means a flood only ever
    gets one "slow down" reply per window, not one per excess message.
    """

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: Message | CallbackQuery,
        data: dict[str, Any],
    ) -> Any:
        session = data.get("session")
        tg_user = event.from_user
        if session is None or tg_user is None:
            return await handler(event, data)

        try:
            await rate_limit_service.enforce(session, "bot_command", str(tg_user.id), notify_once=True)
        except RateLimited as exc:
            if exc.notify:
                await self._notify(session, event, tg_user)
            return None

        return await handler(event, data)

    @staticmethod
    async def _notify(session, event: Message | CallbackQuery, tg_user) -> None:
        user = await workspace_service.get_or_create_user(
            session, telegram_user_id=tg_user.id, username=tg_user.username, full_name=tg_user.full_name,
        )
        text = t("security.rate_limited", user.language.value)
        if isinstance(event, CallbackQuery):
            try:
                await event.answer(text, show_alert=True)
            except TelegramBadRequest:
                pass
        else:
            await event.answer(text)


class MaintenanceModeMiddleware(BaseMiddleware):
    """پنل ادمین → 🚦 وضعیت ربات → حالت تعمیر: blocks every regular user
    while maintenance is active/due, but never a Platform Admin — someone
    has to be able to reach the panel and turn it back off. Registered as
    an inner middleware (same slot as `RateLimitMiddleware`) so it only
    runs once a handler's filters already matched.
    """

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: Message | CallbackQuery,
        data: dict[str, Any],
    ) -> Any:
        session = data.get("session")
        tg_user = event.from_user
        if session is None or tg_user is None:
            return await handler(event, data)

        from dastyar.bot.handlers.platform_admin.common import is_platform_admin

        if await is_platform_admin(session, tg_user.id):
            return await handler(event, data)

        if not await bot_status_service.is_maintenance_active(session):
            return await handler(event, data)

        user = await workspace_service.get_or_create_user(
            session, telegram_user_id=tg_user.id, username=tg_user.username, full_name=tg_user.full_name,
        )
        state = await bot_status_service.get_maintenance_state(session)
        text = (state or {}).get("message") or t("botstatus.maintenance_active_message", user.language.value)
        if isinstance(event, CallbackQuery):
            try:
                await event.answer(text, show_alert=True)
            except TelegramBadRequest:
                pass
        else:
            await event.answer(text)
        return None


class ForceSubscriptionMiddleware(BaseMiddleware):
    """Mandatory Membership gate (sections 13-18), enforced before every
    request rather than only at `/start` (`bot/handlers/start.py`'s own
    call stays too — harmless double-check for that one entrypoint).
    Without this, a user who passed the gate once and later left a
    mandatory channel could keep using every other button/command for the
    rest of their session. Same inner-middleware slot as RateLimitMiddleware
    /MaintenanceModeMiddleware, so it only runs once a handler's own
    filters already matched.

    The Force Subscription router's own "بررسی عضویت" callback
    (`fsub:check`) is exempt: that handler calls `enforce` itself to
    re-verify and report the result, so gating the very button meant to
    trigger the recheck would make it permanently unreachable once blocked.
    """

    _EXEMPT_CALLBACK_DATA = {"fsub:check"}

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: Message | CallbackQuery,
        data: dict[str, Any],
    ) -> Any:
        session = data.get("session")
        tg_user = event.from_user
        if session is None or tg_user is None:
            return await handler(event, data)
        if isinstance(event, CallbackQuery) and event.data in self._EXEMPT_CALLBACK_DATA:
            return await handler(event, data)

        from dastyar.bot.handlers.force_subscription import enforce, remember_blocked_update

        if not await enforce(session, event):
            # «✅ عضو شدم» replays this update so the user's action continues.
            remember_blocked_update(tg_user.id, data.get("event_update"))
            return None
        return await handler(event, data)


class CallbackAnswerMiddleware(BaseMiddleware):
    """Telegram keeps a button's tap spinner running until the bot calls
    `answerCallbackQuery`. Most handlers here never call `callback.answer()`
    themselves (they just push a new message), so without this safety net
    every button looks "stuck" to the user — the classic symptom of a user
    tapping the same button many times in a row, each tap sending a fresh
    message. This runs after every callback-query handler (success or
    failure) and answers it if nothing already did.
    """

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: CallbackQuery,
        data: dict[str, Any],
    ) -> Any:
        try:
            return await handler(event, data)
        finally:
            try:
                await event.answer()
            except TelegramBadRequest:
                pass
            except Exception:
                logger.exception("failed to auto-answer callback_query id=%s", event.id)
