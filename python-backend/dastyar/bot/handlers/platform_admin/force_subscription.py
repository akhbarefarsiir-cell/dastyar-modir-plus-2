import html

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button, confirm_cancel
from dastyar.bot.states import AddMandatoryMembership, EditMembershipChatId, EditMembershipLink, EditMembershipOrder, EditMembershipTitle
from dastyar.i18n import all_variants, t
from dastyar.integrations.telegram_api import (
    TelegramAPIError,
    get_bot_id,
    get_chat_member,
)
from dastyar.models.enums import MembershipKind
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.core.tenant import PlatformContext
from dastyar.services import audit_service, feature_flag_service, force_subscription_service

router = Router(name="platform_admin_force_subscription")

FEATURE_KEY = "force_subscription_enabled"


async def _audit(session: AsyncSession, ctx: PlatformContext, action: str, target_id: str | None = None, **meta) -> None:
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action=f"force_subscription.{action}",
        target_type="mandatory_membership", target_id=target_id, meta=meta,
    )


def _chat_ref(message: Message) -> str:
    """A forwarded channel post, `@username`, a `-100…` id or a t.me link."""
    origin_chat = getattr(getattr(message, "forward_origin", None), "chat", None)
    if origin_chat is not None:
        return str(origin_chat.id)
    return force_subscription_service.normalize_chat_ref(message.text or "")


async def _inspect_or_explain(message: Message, ctx: PlatformContext, chat_ref: str, cancel_cb: str) -> dict | None:
    """Live validation; on failure tells the admin why and returns None (state is kept)."""
    try:
        return await force_subscription_service.inspect_channel(chat_ref)
    except force_subscription_service.BotNotChannelAdmin as exc:
        text = t("padmin.fsub_bot_not_admin", ctx.language, status=exc.status)
    except TelegramAPIError as exc:
        text = t("padmin.fsub_chat_unreachable", ctx.language, error=html.escape(str(exc)))
    await message.answer(text, parse_mode="HTML", reply_markup=back_button(cancel_cb, ctx.language))
    return None


def _memberships_keyboard(items: list[MandatoryMembership], lang: str, *, feature_enabled: bool = True) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(
        text=t("padmin.fsub_feature_on" if feature_enabled else "padmin.fsub_feature_off", lang),
        callback_data="padmin:fsub_feature_toggle",
    )]]
    rows += [[InlineKeyboardButton(text=f"{'✅' if m.is_active else '⛔️'} {m.display_title}", callback_data=f"padmin:fsub_view:{m.id}")] for m in items]
    rows.append([InlineKeyboardButton(text=t("padmin.add_button", lang), callback_data="padmin:fsub_add")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_force_sub_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    items = list((await session.execute(select(MandatoryMembership))).scalars().all())
    enabled = await feature_flag_service.is_feature_enabled(session, FEATURE_KEY)
    await reply(event, t("padmin.force_sub_title", ctx.language), reply_markup=_memberships_keyboard(items, ctx.language, feature_enabled=enabled))


router.callback_query(lambda c: c.data == "padmin:force_sub")(on_force_sub_menu)
router.message(F.text.in_(all_variants("padmin.menu.force_sub")))(on_force_sub_menu)


@router.callback_query(lambda c: c.data == "padmin:fsub_feature_toggle")
async def on_fsub_feature_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """On/off for the whole mandatory-membership gate (the channel list is kept)."""
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    enabled = not await feature_flag_service.is_feature_enabled(session, FEATURE_KEY)
    await feature_flag_service.set_feature_enabled(session, FEATURE_KEY, enabled)
    await _audit(session, ctx, "feature_toggle", enabled=enabled)
    await on_force_sub_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:fsub_add_cancel")
async def on_fsub_add_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_force_sub_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:fsub_add")
async def on_fsub_add_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await state.set_state(AddMandatoryMembership.waiting_title)
    await callback.message.answer(t("padmin.ask_membership_title", ctx.language), reply_markup=back_button("padmin:fsub_add_cancel", ctx.language))


@router.message(AddMandatoryMembership.waiting_title)
async def on_fsub_title(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    await state.update_data(title=message.text.strip()[:255])
    await state.set_state(AddMandatoryMembership.waiting_chat_id)
    await message.answer(t("padmin.ask_membership_chat_id", ctx.language), parse_mode="HTML", reply_markup=back_button("padmin:fsub_add_cancel", ctx.language))


@router.message(AddMandatoryMembership.waiting_chat_id)
async def on_fsub_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    info = await _inspect_or_explain(message, ctx, _chat_ref(message), "padmin:fsub_add_cancel")
    if info is None:
        return
    if info["invite_link"]:
        # Public username or a link the bot could create itself — nothing left to ask.
        data = await state.get_data()
        await _create(session, ctx, title=data.get("title") or info["title"], chat_id=info["chat_id"], link=info["invite_link"])
        await state.set_state(None)
        await message.answer(t("padmin.membership_added", ctx.language), reply_markup=back_button("padmin:force_sub", ctx.language))
        return
    await state.update_data(chat_id=info["chat_id"])
    await state.set_state(AddMandatoryMembership.waiting_link)
    await message.answer(t("padmin.ask_invite_link", ctx.language), reply_markup=back_button("padmin:fsub_add_cancel", ctx.language))


async def _create(session: AsyncSession, ctx: PlatformContext, *, title: str, chat_id: str, link: str | None) -> MandatoryMembership:
    membership = await force_subscription_service.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title=title, chat_id=chat_id, invite_link=link,
    )
    await _audit(session, ctx, "add", membership.id, chat_id=chat_id, title=title)
    return membership


@router.message(AddMandatoryMembership.waiting_link)
async def on_fsub_link(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    data = await state.get_data()
    text = (message.text or "").strip()
    link = None if text in ("", "-") else text

    await _create(session, ctx, title=data["title"], chat_id=data["chat_id"], link=link)
    await state.set_state(None)
    await message.answer(t("padmin.membership_added", ctx.language), reply_markup=back_button("padmin:force_sub", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_view:"))
async def on_fsub_view(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    membership = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership_id))).scalar_one()

    toggle_label = t("padmin.disable_button", ctx.language) if membership.is_active else t("padmin.enable_button", ctx.language)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.edit_membership_title_button", ctx.language), callback_data=f"padmin:fsub_edit_title:{membership.id}")],
        [InlineKeyboardButton(text=t("padmin.edit_membership_chat_id_button", ctx.language), callback_data=f"padmin:fsub_edit_chatid:{membership.id}")],
        [InlineKeyboardButton(text=t("padmin.edit_membership_link_button", ctx.language), callback_data=f"padmin:fsub_edit_link:{membership.id}")],
        [InlineKeyboardButton(text=t("padmin.edit_membership_order_button", ctx.language), callback_data=f"padmin:fsub_edit_order:{membership.id}")],
        [InlineKeyboardButton(text=t("padmin.test_connection_button", ctx.language), callback_data=f"padmin:fsub_test:{membership.id}")],
        [InlineKeyboardButton(text=toggle_label, callback_data=f"padmin:fsub_toggle:{membership.id}")],
        [InlineKeyboardButton(text=t("padmin.delete_button", ctx.language), callback_data=f"padmin:fsub_delete:{membership.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:force_sub")],
    ])
    await callback.message.answer(
        t(
            "padmin.membership_detail", ctx.language,
            title=membership.display_title, chat_id=membership.chat_id,
            invite_link=membership.invite_link or "—", scope=membership.scope, display_order=membership.display_order,
        ),
        parse_mode="HTML", reply_markup=kb,
    )


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_test:"))
async def on_fsub_test(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Diagnostic for the #1 real-world reason membership checks never
    pass for anyone: `chat_id` isn't in a format `getChatMember` accepts.
    Tests the *bot's own* membership in that chat — if this fails, the
    chat_id itself is wrong (or the bot was never actually added there),
    regardless of what any real user does.
    """
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    membership = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership_id))).scalar_one()

    try:
        member = await get_chat_member(membership.chat_id, get_bot_id())
        status = member.get("status")
        if status in ("administrator", "creator", "member"):
            text = t("padmin.membership_test_ok", ctx.language, status=status)
        else:
            text = t("padmin.membership_test_wrong_status", ctx.language, status=status)
    except TelegramAPIError as exc:
        text = t("padmin.membership_test_failed", ctx.language, error=exc)

    await callback.message.answer(text, parse_mode="HTML", reply_markup=back_button(f"padmin:fsub_view:{membership.id}", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_toggle:"))
async def on_fsub_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    membership = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership_id))).scalar_one()
    await force_subscription_service.set_membership_active(session, membership, not membership.is_active)
    await _audit(session, ctx, "toggle", membership.id, active=membership.is_active)
    await callback.answer(t("padmin.membership_toggled", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_delete:"))
async def on_fsub_delete(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Asks first; the real delete is `padmin:fsub_delyes:<id>`."""
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    membership = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership_id))).scalar_one()
    await callback.message.answer(
        t("padmin.fsub_delete_confirm", ctx.language, title=html.escape(membership.display_title)),
        reply_markup=confirm_cancel(f"padmin:fsub_delyes:{membership.id}", f"padmin:fsub_view:{membership.id}", ctx.language),
    )


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_delyes:"))
async def on_fsub_delete_confirmed(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    membership = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership_id))).scalar_one_or_none()
    if membership is None:  # double tap: already deleted
        await on_force_sub_menu(callback, session, state)
        return
    await _audit(session, ctx, "delete", membership.id, chat_id=membership.chat_id, title=membership.display_title)
    await force_subscription_service.delete_membership(session, membership)
    await callback.message.answer(t("padmin.membership_deleted", ctx.language), reply_markup=back_button("padmin:force_sub", ctx.language))


# ======================= Edit an existing membership =======================
# Title/chat_id/invite_link/display_order, each a small its-own-state wizard
# (mirrors plans.py's edit-name/edit-price pattern) — `edit_membership_id`
# in FSM data carries the target row between the "start" callback and the
# following text message.

@router.callback_query(lambda c: c.data == "padmin:fsub_edit_cancel")
async def on_fsub_edit_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_force_sub_menu(callback, session, state)


async def _get_membership_for_edit(session: AsyncSession, state: FSMContext) -> MandatoryMembership:
    data = await state.get_data()
    return (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == data["edit_membership_id"]))).scalar_one()


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_edit_title:"))
async def on_fsub_edit_title_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    await state.update_data(edit_membership_id=membership_id)
    await state.set_state(EditMembershipTitle.waiting_title)
    await callback.message.answer(t("padmin.ask_new_membership_title", ctx.language), reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))


@router.message(EditMembershipTitle.waiting_title)
async def on_fsub_edit_title_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    title = message.text.strip()[:255]
    if not title:
        await message.answer(t("padmin.ask_new_membership_title", ctx.language), reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))
        return

    membership = await _get_membership_for_edit(session, state)
    await force_subscription_service.update_membership_title(session, membership, title)
    await state.set_state(None)
    await message.answer(t("padmin.membership_title_updated", ctx.language), reply_markup=back_button(f"padmin:fsub_view:{membership.id}", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_edit_chatid:"))
async def on_fsub_edit_chat_id_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    await state.update_data(edit_membership_id=membership_id)
    await state.set_state(EditMembershipChatId.waiting_chat_id)
    await callback.message.answer(t("padmin.ask_new_membership_chat_id", ctx.language), parse_mode="HTML", reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))


@router.message(EditMembershipChatId.waiting_chat_id)
async def on_fsub_edit_chat_id_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    chat_ref = _chat_ref(message)
    if not chat_ref:
        await message.answer(t("padmin.ask_new_membership_chat_id", ctx.language), parse_mode="HTML", reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))
        return
    info = await _inspect_or_explain(message, ctx, chat_ref, "padmin:fsub_edit_cancel")
    if info is None:
        return

    membership = await _get_membership_for_edit(session, state)
    await force_subscription_service.update_membership_chat_id(session, membership, info["chat_id"])
    await _audit(session, ctx, "edit_chat_id", membership.id, chat_id=info["chat_id"])
    await state.set_state(None)
    await message.answer(t("padmin.membership_chat_id_updated", ctx.language), reply_markup=back_button(f"padmin:fsub_view:{membership.id}", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_edit_link:"))
async def on_fsub_edit_link_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    await state.update_data(edit_membership_id=membership_id)
    await state.set_state(EditMembershipLink.waiting_link)
    await callback.message.answer(t("padmin.ask_new_membership_link", ctx.language), reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))


@router.message(EditMembershipLink.waiting_link)
async def on_fsub_edit_link_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    link = None if message.text.strip() == "-" else message.text.strip()

    membership = await _get_membership_for_edit(session, state)
    await force_subscription_service.update_membership_invite_link(session, membership, link)
    await state.set_state(None)
    await message.answer(t("padmin.membership_link_updated", ctx.language), reply_markup=back_button(f"padmin:fsub_view:{membership.id}", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:fsub_edit_order:"))
async def on_fsub_edit_order_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    membership_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    await state.update_data(edit_membership_id=membership_id)
    await state.set_state(EditMembershipOrder.waiting_order)
    await callback.message.answer(t("padmin.ask_new_membership_order", ctx.language), reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))


@router.message(EditMembershipOrder.waiting_order)
async def on_fsub_edit_order_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.force_subscription")
    try:
        order = int(message.text.strip())
    except ValueError:
        await message.answer(t("padmin.invalid_membership_order", ctx.language), reply_markup=back_button("padmin:fsub_edit_cancel", ctx.language))
        return

    membership = await _get_membership_for_edit(session, state)
    await force_subscription_service.update_membership_display_order(session, membership, order)
    await state.set_state(None)
    await message.answer(t("padmin.membership_order_updated", ctx.language), reply_markup=back_button(f"padmin:fsub_view:{membership.id}", ctx.language))
