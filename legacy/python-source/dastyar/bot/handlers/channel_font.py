""""🔤 فونت این کانال" — lets a channel's own admin set/replace a font
per weight (bold/medium/regular) for THIS channel's own "🎴 تولید محتوای
تصویری" (story/post) generation, independent of the platform-wide
default font (`bot/handlers/platform_admin/user_defaults.py`'s own font
screen). Same shape as that platform screen — opening a weight's screen
always shows a rendered sample of the currently-effective font + its
real name first, with "change font" / "revert to platform default"
below it — just scoped to one Channel instead of the whole platform
(`services/content_font_service.py`'s `channel_font_status`/
`set_channel_custom_font`/`resolve_font_bytes_for_channel`).
"""

from aiogram import Router
from aiogram.fsm.context import FSMContext
from aiogram.types import BufferedInputFile, CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.states import ChannelFontSetup
from dastyar.content.font_preview import font_display_name, render_font_sample
from dastyar.i18n import t
from dastyar.integrations.telegram_api import TelegramAPIError, download_file_bytes
from dastyar.services import content_font_service, workspace_service

router = Router(name="channel_font")

_WEIGHT_NAME_KEY = {
    "bold": "padmin.font_weight.bold",
    "medium": "padmin.font_weight.medium",
    "regular": "padmin.font_weight.regular",
}


def _weight_menu_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text=t(_WEIGHT_NAME_KEY[weight], lang), callback_data=f"chfont:weight:{channel_id}:{weight}")]
        for weight in content_font_service.FONT_WEIGHTS
    ]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.callback_query(lambda c: c.data.startswith("chfont:menu:"))
async def on_channel_font_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await callback.message.answer(t("chfont.menu_title", ctx.language, name=channel.name), reply_markup=_weight_menu_keyboard(channel_id, ctx.language))


def _weight_status_key(custom_file_id: str | None) -> str:
    return "chfont.status_custom" if custom_file_id else "chfont.status_platform_default"


def _weight_keyboard(channel_id: str, weight: str, custom_file_id: str | None, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=t("chfont.replace_button", lang), callback_data=f"chfont:replace:{channel_id}:{weight}")]]
    if custom_file_id:
        rows.append([InlineKeyboardButton(text=t("chfont.revert_button", lang), callback_data=f"chfont:revert:{channel_id}:{weight}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chfont:menu:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _render_weight_screen(channel, weight: str, lang: str) -> tuple[str, InlineKeyboardMarkup]:
    custom_file_id = content_font_service.channel_font_status(channel)[weight]
    text = f"{t(_WEIGHT_NAME_KEY[weight], lang)}\n\n{t(_weight_status_key(custom_file_id), lang)}"
    return text, _weight_keyboard(channel.id, weight, custom_file_id, lang)


async def _current_font_bytes(session: AsyncSession, channel, weight: str) -> bytes | None:
    custom_file_id = content_font_service.channel_font_status(channel)[weight]
    if custom_file_id:
        try:
            return await download_file_bytes(custom_file_id)
        except TelegramAPIError:
            return None
    # No channel-level override — the "current" font is whatever the
    # platform-wide layer resolves to for this weight (its own custom
    # upload, or the bundled default), same effective font this
    # channel's own generations use today.
    platform_fonts = await content_font_service.resolve_font_bytes(session)
    return platform_fonts.get(weight)


async def _show_weight_screen(message: Message, session: AsyncSession, channel, weight: str, lang: str, *, prefix: str | None = None) -> None:
    """One single message — sample photo + status text (+ an optional
    confirmation prefix, e.g. "replaced"/"reverted") + the actual
    replace/revert buttons, all together — never a photo followed moments
    later by a second, separate text message. Two sequential messages
    gave no real chance to look at the sample before the next message
    landed right on top of it (regression reported after the previous
    round split them in two)."""
    custom_bytes = await _current_font_bytes(session, channel, weight)
    text, kb = await _render_weight_screen(channel, weight, lang)
    if prefix:
        text = f"{prefix}\n\n{text}"
    try:
        sample_png = render_font_sample(weight, custom_bytes)
        name = font_display_name(weight, custom_bytes)
        caption = f"{t('chfont.current_font_caption', lang, name=name)}\n\n{text}"
        await message.answer_photo(BufferedInputFile(sample_png, filename="font_sample.png"), caption=caption, reply_markup=kb)
    except Exception:
        await message.answer(text, reply_markup=kb)  # best-effort preview only — never blocks the screen itself


@router.callback_query(lambda c: c.data.startswith("chfont:weight:"))
async def on_channel_font_weight(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, weight = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    if weight not in content_font_service.FONT_WEIGHTS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await _show_weight_screen(callback.message, session, channel, weight, ctx.language)


@router.callback_query(lambda c: c.data.startswith("chfont:revert:"))
async def on_channel_font_revert(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, weight = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    if weight not in content_font_service.FONT_WEIGHTS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await content_font_service.set_channel_custom_font(session, channel, weight, None)
    await _show_weight_screen(callback.message, session, channel, weight, ctx.language, prefix=t("chfont.reverted_msg", ctx.language))


@router.callback_query(lambda c: c.data.startswith("chfont:replace:"))
async def on_channel_font_replace_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, weight = callback.data.split(":", 3)
    ctx = await resolve_active_context(session, callback, state)
    if weight not in content_font_service.FONT_WEIGHTS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return

    await state.update_data(chfont_channel_id=channel_id, chfont_weight=weight)
    await state.set_state(ChannelFontSetup.waiting_upload)
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"chfont:weight:{channel_id}:{weight}")]])
    await callback.message.answer(t("chfont.ask_upload", ctx.language), reply_markup=kb)


@router.message(ChannelFontSetup.waiting_upload)
async def on_channel_font_upload_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id, weight = data.get("chfont_channel_id"), data.get("chfont_weight")
    if weight not in content_font_service.FONT_WEIGHTS:
        await state.set_state(None)
        await message.answer(t("common.not_found", ctx.language))
        return

    file_name = (message.document.file_name or "") if message.document else ""
    if not message.document or not file_name.lower().endswith(content_font_service.FONT_FILE_EXTENSIONS):
        await message.answer(t("chfont.invalid_upload", ctx.language))
        return

    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await content_font_service.set_channel_custom_font(session, channel, weight, message.document.file_id)
    await state.set_state(None)
    await _show_weight_screen(message, session, channel, weight, ctx.language, prefix=t("chfont.replaced_msg", ctx.language))
