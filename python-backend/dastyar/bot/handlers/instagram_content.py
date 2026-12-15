""""🎬 محتوای اینستاگرامی" (section: reintroduced from an earlier/base bot,
this time scoped to each channel rather than a single workspace-wide
menu) — reachable from a channel's own settings screen
(`bot/handlers/channels.py::on_view_channel`).

Five content kinds (`instagram_content_service.KINDS`), each with its own
background-image state (default sample / channel custom upload / removed
— `instagram_content_service.channel_kind_status`) and its own generation
wizard. Every wizard ends on a PREVIEW — the rendered slide(s) sent to the
admin's own chat first — with three actions, present on every screen this
module renders (a fresh preview, or one reopened from "🕘 تولیدات اخیر"):
- "📝 تعیین کپشن و ارسال در کانال": ask an optional caption, then post.
- "💾 نیازی به ارسال در کانال نیست": exit without posting — the
  generation is already saved as a draft (from the moment its preview was
  first rendered) and stays editable in "🕘 تولیدات اخیر" for 24h.
- "✏️ ویرایش": re-collect title/body/items and re-render, in place —
  this is the "امکان ویرایش تصاویر و محتوا" the base bot had.

Every generation is tracked in `GeneratedContentFile` from the moment its
preview renders (`instagram_content_service.save_generation`), both for
"🕘 تولیدات اخیر" and for the requested 24-hour auto-delete of its
preview message(s) (`workers/tasks.py::cleanup_generated_content_previews`
— never the actual channel post, only the admin's own scratch preview).
"""

from aiogram import Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import require_active_subscription, resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.states import InstagramContentGenerate
from dastyar.content import story_render
from dastyar.i18n import t
from dastyar.integrations.telegram_api import (
    TelegramAPIError,
    delete_message,
    download_file_bytes,
    send_photo,
    send_photo_bytes,
)
from dastyar.models.content import GeneratedContentFile
from dastyar.models.workspace import Channel
from dastyar.services import content_font_service, instagram_content_service, workspace_service, workspace_settings_service
from dastyar.services.watermark_service import SETTING_KEY as WATERMARK_KEY

router = Router(name="instagram_content")

_KIND_NAME_KEY = {
    "story_single": "ig.kind.story_single",
    "story_digest": "ig.kind.story_digest",
    "video_cover": "ig.kind.video_cover",
    "post_single": "ig.kind.post_single",
    "post_multi": "ig.kind.post_multi",
}
_STATUS_KEY = {"default": "ig.status_default", "custom": "ig.status_custom", "removed": "ig.status_removed"}


async def _get_channel(session: AsyncSession, ctx, channel_id: str) -> Channel | None:
    channels = await workspace_service.list_channels(session, ctx)
    return next((c for c in channels if c.id == channel_id), None)


async def _get_workspace_logo_bytes(session: AsyncSession, workspace_id: str) -> bytes | None:
    config = await workspace_settings_service.get_setting(session, workspace_id, WATERMARK_KEY)
    if not config or not config.get("enabled") or not config.get("logo_file_id"):
        return None
    try:
        return await download_file_bytes(config["logo_file_id"])
    except TelegramAPIError:
        return None


def _menu_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text=t(_KIND_NAME_KEY[kind], lang), callback_data=f"ig:kind:{channel_id}:{kind}")]
        for kind in instagram_content_service.KINDS
    ]
    rows.append([InlineKeyboardButton(text=t("ig.recent_button", lang), callback_data=f"ig:recent:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.callback_query(lambda c: c.data.startswith("ig:menu:"))
async def on_ig_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not await require_active_subscription(callback, session, ctx, message_key="content.need_subscription"):
        return
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await callback.message.answer(t("ig.menu_title", ctx.language, name=channel.name), reply_markup=_menu_keyboard(channel_id, ctx.language))


def _kind_keyboard(channel_id: str, kind: str, status: str, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=t("ig.create_button", lang), callback_data=f"ig:mk:{channel_id}:{kind}")]]
    if status == "removed":
        rows.append([InlineKeyboardButton(text=t("ig.restore_default_button", lang), callback_data=f"ig:restoredef:{channel_id}:{kind}")])
    elif status == "custom":
        # "ig:revert:" (not "ig:revertcustom:") is deliberate: with the
        # longest kind name ("story_single"/"story_digest", 12 chars) and
        # a full 36-char channel UUID, "ig:revertcustom:" pushed this
        # specific callback_data to 65 bytes — 1 over Telegram's 64-byte
        # hard limit, so the whole keyboard was silently rejected
        # (BUTTON_DATA_INVALID) for exactly those two kinds.
        rows.append([InlineKeyboardButton(text=t("ig.revert_to_default_button", lang), callback_data=f"ig:revert:{channel_id}:{kind}")])
        rows.append([InlineKeyboardButton(text=t("ig.remove_default_button", lang), callback_data=f"ig:rmdef:{channel_id}:{kind}")])
    else:
        rows.append([InlineKeyboardButton(text=t("ig.remove_default_button", lang), callback_data=f"ig:rmdef:{channel_id}:{kind}")])
    rows.append([InlineKeyboardButton(text=t("ig.change_background_button", lang), callback_data=f"ig:chbg:{channel_id}:{kind}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"ig:menu:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _render_kind_screen(session: AsyncSession, ctx, channel: Channel, kind: str) -> tuple[str, InlineKeyboardMarkup]:
    status = instagram_content_service.channel_kind_status(channel, kind)
    text = f"{t(_KIND_NAME_KEY[kind], ctx.language)}\n\n{t(_STATUS_KEY[status], ctx.language)}"
    return text, _kind_keyboard(channel.id, kind, status, ctx.language)


@router.callback_query(lambda c: c.data.startswith("ig:kind:"))
async def on_ig_kind(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    text, kb = await _render_kind_screen(session, ctx, channel, kind)
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("ig:rmdef:"))
async def on_ig_remove_default(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await instagram_content_service.set_default_removed(session, channel, kind, True)
    text, kb = await _render_kind_screen(session, ctx, channel, kind)
    await callback.message.answer(f"{t('ig.default_removed_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("ig:restoredef:"))
async def on_ig_restore_default(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await instagram_content_service.set_default_removed(session, channel, kind, False)
    text, kb = await _render_kind_screen(session, ctx, channel, kind)
    await callback.message.answer(f"{t('ig.default_restored_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("ig:revert:"))
async def on_ig_revert_custom(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await instagram_content_service.set_custom_background(session, channel, kind, None)
    text, kb = await _render_kind_screen(session, ctx, channel, kind)
    await callback.message.answer(f"{t('ig.reverted_to_default_msg', ctx.language)}\n\n{text}", reply_markup=kb)


# --- "🖼 تغییر تصویر و تنظیمات": upload a custom background photo ---

@router.callback_query(lambda c: c.data.startswith("ig:chbg:"))
async def on_ig_change_background_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await state.update_data(ig_channel_id=channel_id, ig_kind=kind)
    await state.set_state(InstagramContentGenerate.waiting_custom_background)
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data=f"ig:kind:{channel_id}:{kind}")]])
    await callback.message.answer(t("ig.ask_custom_background", ctx.language), reply_markup=kb)


@router.message(InstagramContentGenerate.waiting_custom_background)
async def on_ig_custom_background_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id, kind = data["ig_channel_id"], data["ig_kind"]
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None:
        await state.set_state(None)
        await message.answer(t("common.not_found", ctx.language))
        return

    if not message.photo:
        await message.answer(t("ig.invalid_background", ctx.language))
        return

    file_id = message.photo[-1].file_id
    await instagram_content_service.set_custom_background(session, channel, kind, file_id)
    await state.set_state(None)
    text, kb = await _render_kind_screen(session, ctx, channel, kind)
    await message.answer(f"{t('ig.custom_background_saved_msg', ctx.language)}\n\n{text}", reply_markup=kb)


# --- generation wizard: title -> (body | digest items) -> preview ---

@router.callback_query(lambda c: c.data.startswith("ig:mk:"))
async def on_ig_create_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, kind = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    if not await require_active_subscription(callback, session, ctx, message_key="content.need_subscription"):
        return
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None or kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    # `ig_draft_id` must not survive from an unrelated earlier generation
    # in this same FSM session — `_generate_and_preview` treats a present
    # `ig_draft_id` as "✏️ ویرایش" of that row (updating it in place), so
    # a stale one here would silently overwrite a previous, unrelated
    # draft instead of creating a new one. `ig:edit` is the only path
    # that's supposed to carry it forward.
    await state.update_data(ig_channel_id=channel_id, ig_kind=kind, ig_draft_id=None)
    await state.set_state(InstagramContentGenerate.waiting_title)
    cancel_kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data=f"ig:kind:{channel_id}:{kind}")]])
    prompt_key = "ig.ask_headline" if kind == "story_digest" else "ig.ask_title"
    await callback.message.answer(t(prompt_key, ctx.language), reply_markup=cancel_kb)


@router.message(InstagramContentGenerate.waiting_title)
async def on_ig_title(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id, kind = data["ig_channel_id"], data["ig_kind"]
    title = message.text.strip()[:200]
    await state.update_data(ig_title=title)

    await state.set_state(InstagramContentGenerate.waiting_body)
    prompt_key = "ig.ask_items" if kind == "story_digest" else "ig.ask_body"
    cancel_kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data=f"ig:kind:{channel_id}:{kind}")]])
    await message.answer(t(prompt_key, ctx.language), reply_markup=cancel_kb)


@router.message(InstagramContentGenerate.waiting_body)
async def on_ig_body(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    kind = data["ig_kind"]

    if kind == "story_digest":
        items = [line.strip() for line in message.text.splitlines() if line.strip()][:5]
        if not items:
            await message.answer(t("ig.invalid_items", ctx.language))
            return
        await state.update_data(ig_items=items)
    else:
        body = None if message.text.strip() == "-" else message.text.strip()
        await state.update_data(ig_body=body)

    await _generate_and_preview(message, session, ctx, state)


def _render_slides(kind: str, data: dict, *, background_bytes: bytes | None, watermark_bytes: bytes | None, fonts: dict[str, bytes] | None = None) -> list[bytes]:
    title = data.get("ig_title", "")
    if kind == "story_single":
        return [story_render.render_single(title, data.get("ig_body"), background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)]
    if kind == "video_cover":
        return [story_render.render_video_cover(title, data.get("ig_body"), background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)]
    if kind == "story_digest":
        return [story_render.render_digest(title, data.get("ig_items", []), background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)]
    if kind == "post_single":
        return [story_render.render_post_single(title, data.get("ig_body"), background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)]
    if kind == "post_multi":
        return story_render.render_post_multi(title, data.get("ig_body") or "", background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)
    raise ValueError(f"unknown instagram content kind: {kind}")


def _preview_control_keyboard(channel_id: str, kind: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("ig.send_caption_button", lang), callback_data="ig:send_caption")],
        [InlineKeyboardButton(text=t("ig.save_draft_button", lang), callback_data="ig:save_draft")],
        [InlineKeyboardButton(text=t("ig.edit_button", lang), callback_data="ig:edit")],
        [InlineKeyboardButton(text=t("common.back", lang), callback_data=f"ig:kind:{channel_id}:{kind}")],
    ])


async def _generate_and_preview(message: Message, session: AsyncSession, ctx, state: FSMContext) -> None:
    """Renders+sends a fresh preview and saves it as a draft
    (`GeneratedContentFile`, `status="draft"`) — used both for a brand
    new generation and for "✏️ ویرایش" (where `ig_draft_id` is already in
    FSM state, so the existing row is updated in place and its stale
    preview messages are cleaned up first, rather than piling up a new
    copy in the chat on every edit).
    """
    data = await state.get_data()
    channel_id, kind = data["ig_channel_id"], data["ig_kind"]
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None:
        await state.set_state(None)
        await message.answer(t("common.not_found", ctx.language))
        return

    background_bytes = await instagram_content_service.resolve_background_bytes(session, channel, kind)
    watermark_bytes = await _get_workspace_logo_bytes(session, ctx.workspace_id)
    fonts = await content_font_service.resolve_font_bytes_for_channel(session, channel)
    slides = _render_slides(kind, data, background_bytes=background_bytes, watermark_bytes=watermark_bytes, fonts=fonts)

    existing = None
    draft_id = data.get("ig_draft_id")
    if draft_id:
        existing = await instagram_content_service.get_draft(session, draft_id)
        if existing is not None:
            for old_message_id in existing.message_ids:
                await delete_message(existing.chat_id, old_message_id)

    admin_chat_id = message.chat.id
    message_ids: list[int] = []
    file_ids: list[str] = []
    for slide in slides:
        resp = await send_photo_bytes(admin_chat_id, slide)
        message_ids.append(resp["message_id"])
        file_ids.append(resp["photo"][-1]["file_id"])

    row = await instagram_content_service.save_generation(
        session, existing=existing, workspace_id=ctx.workspace_id, channel_id=channel_id, kind=kind,
        title=data.get("ig_title", ""), body=data.get("ig_body"), items=data.get("ig_items"),
        chat_id=admin_chat_id, message_ids=message_ids, file_ids=file_ids,
    )

    await state.update_data(ig_draft_id=row.id)
    await state.set_state(None)
    await message.answer(t("ig.preview_caption", ctx.language), reply_markup=_preview_control_keyboard(channel_id, kind, ctx.language))


@router.callback_query(lambda c: c.data == "ig:edit")
async def on_ig_edit(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    channel_id, kind = data.get("ig_channel_id"), data.get("ig_kind")
    if not channel_id or not kind:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await state.set_state(InstagramContentGenerate.waiting_title)
    cancel_kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data=f"ig:kind:{channel_id}:{kind}")]])
    prompt_key = "ig.ask_headline" if kind == "story_digest" else "ig.ask_title"
    await callback.message.answer(t(prompt_key, ctx.language), reply_markup=cancel_kb)


@router.callback_query(lambda c: c.data == "ig:save_draft")
async def on_ig_save_draft(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Nothing left to actually save here — every generation is already a
    draft the moment its preview renders (`_generate_and_preview`). This
    button is purely the "بدون ارسال، خارج شو" exit + confirmation.
    """
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    if not data.get("ig_draft_id"):
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await callback.message.answer(t("ig.saved_as_draft_msg", ctx.language))


@router.callback_query(lambda c: c.data == "ig:send_caption")
async def on_ig_send_caption_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    if not data.get("ig_draft_id"):
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await state.set_state(InstagramContentGenerate.waiting_caption)
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data="ig:caption_cancel")]])
    await callback.message.answer(t("ig.ask_caption", ctx.language), reply_markup=kb)


@router.callback_query(lambda c: c.data == "ig:caption_cancel")
async def on_ig_caption_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    channel_id, kind = data.get("ig_channel_id"), data.get("ig_kind")
    await state.set_state(None)
    await callback.message.answer(t("ig.preview_caption", ctx.language), reply_markup=_preview_control_keyboard(channel_id, kind, ctx.language))


async def _send_draft_to_channel(message: Message, session: AsyncSession, ctx, state: FSMContext, *, caption: str) -> None:
    data = await state.get_data()
    channel_id, draft_id = data.get("ig_channel_id"), data.get("ig_draft_id")
    channel = await _get_channel(session, ctx, channel_id) if channel_id else None
    draft = await instagram_content_service.get_draft(session, draft_id) if draft_id else None
    if channel is None or draft is None:
        await message.answer(t("common.not_found", ctx.language))
        return

    sent = 0
    total = len(draft.file_ids)
    for i, file_id in enumerate(draft.file_ids):
        try:
            await send_photo(channel.chat_id, file_id, caption=caption if i == 0 else "")
            sent += 1
        except TelegramAPIError:
            continue

    await instagram_content_service.mark_sent(session, draft)
    await message.answer(t("ig.sent_msg", ctx.language, sent=sent, total=total))


@router.message(InstagramContentGenerate.waiting_caption)
async def on_ig_caption_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    caption = "" if (message.text or "").strip() == "-" else (message.text or "").strip()
    await state.set_state(None)
    await _send_draft_to_channel(message, session, ctx, state, caption=caption)


# --- "🕘 تولیدات اخیر": every draft (status="draft") for this channel,
# still inside its 24-hour window (workers/tasks.py::
# cleanup_generated_content_previews is what actually enforces that
# window — once a row is gone, it simply stops appearing here). ---

def _draft_label(draft: GeneratedContentFile, lang: str) -> str:
    kind_name = t(_KIND_NAME_KEY.get(draft.kind, draft.kind), lang)
    title_excerpt = (draft.title or "")[:30]
    return f"{kind_name} — {title_excerpt}" if title_excerpt else kind_name


@router.callback_query(lambda c: c.data.startswith("ig:recent:"))
async def on_ig_recent_list(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await _get_channel(session, ctx, channel_id)
    if channel is None:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return

    drafts = await instagram_content_service.list_active_drafts(session, channel_id)
    rows = [[InlineKeyboardButton(text=_draft_label(d, ctx.language), callback_data=f"ig:recent_open:{d.id}")] for d in drafts]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"ig:menu:{channel_id}")])
    text = t("ig.recent_title", ctx.language) if drafts else t("ig.recent_empty", ctx.language)
    await callback.message.answer(text, reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("ig:recent_open:"))
async def on_ig_recent_open(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Reopening a draft re-sends its stored slides as a fresh preview
    (deleting the previous copy first, same as an edit does) so "✏️
    ویرایش"/"📝 تعیین کپشن و ارسال"/"💾 نیازی به ارسال..." are available
    right here too — per the request, every screen that shows a
    production's output carries the same controls, not just the one
    right after generating it.
    """
    draft_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    draft = await instagram_content_service.get_draft(session, draft_id)
    if draft is None or draft.channel_id is None:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    channel = await _get_channel(session, ctx, draft.channel_id)
    if channel is None:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return

    for old_message_id in draft.message_ids:
        await delete_message(draft.chat_id, old_message_id)

    admin_chat_id = callback.message.chat.id
    new_message_ids = []
    for file_id in draft.file_ids:
        resp = await send_photo(admin_chat_id, file_id)
        new_message_ids.append(resp["message_id"])
    draft.chat_id = str(admin_chat_id)
    draft.message_ids = new_message_ids
    await session.flush()

    await state.update_data(
        ig_channel_id=draft.channel_id, ig_kind=draft.kind, ig_draft_id=draft.id,
        ig_title=draft.title, ig_body=draft.body, ig_items=draft.items,
    )
    await callback.message.answer(t("ig.preview_caption", ctx.language), reply_markup=_preview_control_keyboard(draft.channel_id, draft.kind, ctx.language))
