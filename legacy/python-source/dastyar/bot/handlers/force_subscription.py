"""Force Subscription gate (sections 13-18) — the UI half of
`services/force_subscription_service.py`. `enforce` is meant to be called
at the top of every entrypoint handler (`/start`, main menu, before
publish, before purchase); it returns True only when every applicable
`MandatoryMembership` scope is satisfied.

When a user is blocked while doing something (a menu button, a command),
`ForceSubscriptionMiddleware` remembers that update; after «✅ عضو شدم»
passes, the same update is fed to the dispatcher again so the user's
original action continues instead of only landing on the main menu.
"""

import logging
import time

from aiogram import Bot, Dispatcher, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message, Update
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import ensure_user, reply
from dastyar.bot.handlers.platform_admin.common import is_platform_admin
from dastyar.i18n import t
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.services import feature_flag_service, force_subscription_service, global_settings_service, workspace_service

router = Router(name="force_subscription")
logger = logging.getLogger(__name__)

BLOCKED_UPDATE_TTL_SECONDS = 15 * 60
_blocked_updates: dict[int, tuple[float, Update]] = {}


def remember_blocked_update(telegram_user_id: int, update: Update | None) -> None:
    """Keep the last blocked message update per user (process memory, short TTL)."""
    if update is None or update.message is None:
        return
    now = time.monotonic()
    for key in [k for k, (at, _) in _blocked_updates.items() if now - at > BLOCKED_UPDATE_TTL_SECONDS]:
        _blocked_updates.pop(key, None)
    _blocked_updates[telegram_user_id] = (now, update)


def pop_blocked_update(telegram_user_id: int) -> Update | None:
    entry = _blocked_updates.pop(telegram_user_id, None)
    if entry is None or time.monotonic() - entry[0] > BLOCKED_UPDATE_TTL_SECONDS:
        return None
    return entry[1]


def _join_url(membership: MandatoryMembership) -> str | None:
    if membership.invite_link:
        return membership.invite_link
    if membership.chat_id.startswith("@"):
        return f"https://t.me/{membership.chat_id[1:]}"
    return None


def _membership_keyboard(pending: list[MandatoryMembership], lang: str) -> InlineKeyboardMarkup:
    """One Join row + one "بررسی عضویت" row per required channel/group —
    every check button re-validates the FULL pending list (the bot must
    see the user as a member everywhere before the Gate passes), a button
    is just placed under each channel so the user doesn't have to scroll
    back down to a single combined button after joining each one.
    """
    rows = []
    for m in pending:
        url = _join_url(m)
        if url:
            rows.append([InlineKeyboardButton(text=t("fsub.join_button", lang, title=m.display_title), url=url)])
        rows.append([InlineKeyboardButton(text=t("fsub.check_button", lang), callback_data="fsub:check")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def enforce(session: AsyncSession, event: Message | CallbackQuery) -> bool:
    if not await feature_flag_service.is_feature_enabled(session, "force_subscription_enabled"):
        return True

    # Mandatory Membership is a gate for the general public (section
    # 13-18) — a Platform Admin already passed a stronger, audited access
    # check to even reach this bot's admin surfaces and must never be
    # blocked from their own platform by a marketing channel they forgot
    # to join.
    if await is_platform_admin(session, event.from_user.id):
        return True

    user = await ensure_user(session, event)
    lang = user.language.value
    workspaces = await workspace_service.list_user_workspaces(session, user.id)
    is_new_user = len(workspaces) == 0

    scopes = force_subscription_service.required_scopes(is_new_user=is_new_user)
    pending = await force_subscription_service.check_all(session, user.id, event.from_user.id, scopes)
    if not pending:
        return True

    custom = await global_settings_service.get_setting(session, "force_subscription_message")
    message_text = custom if isinstance(custom, str) and custom else t("fsub.default_message", lang)
    keyboard = _membership_keyboard(pending, lang)

    await reply(event, message_text, reply_markup=keyboard)
    return False


@router.callback_query(lambda c: c.data == "fsub:check")
async def on_check_membership(
    callback: CallbackQuery, session: AsyncSession, state: FSMContext, bot: Bot | None = None, dispatcher: Dispatcher | None = None,
) -> None:
    user = await ensure_user(session, callback)
    ok = await enforce(session, callback)
    if ok:
        await callback.message.answer(t("fsub.verified", user.language.value))
        blocked = pop_blocked_update(callback.from_user.id)
        if blocked is not None and bot is not None and dispatcher is not None:
            # Commit first: the replay opens its own session and must see the
            # verification rows written above (no duplicate rows).
            await session.commit()
            try:
                await dispatcher.feed_update(bot, blocked)
                return
            except Exception:  # noqa: BLE001 — fall back to the main menu below
                logger.exception("replaying the blocked update failed for user %s", callback.from_user.id)
        from dastyar.bot.handlers.start import show_main_menu

        await show_main_menu(callback, session, state)
    else:
        await callback.answer(t("fsub.still_pending", user.language.value), show_alert=True)
