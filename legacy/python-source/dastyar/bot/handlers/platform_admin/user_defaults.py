""""پنل مدیریت → 🧩 تنظیمات پیش‌فرض کاربران" — the most-requested item in
this round: Platform Admins can view, remove, or replace every default
asset a Workspace gets automatically (نکته مهم‌تر: "مدیران ربات بتونن همه
موارد و فونت‌ها و فایل‌های پیش‌فرض تعیین‌شده رو حذف یا ویرایش کنند").

Three categories, each backed by the platform-override layer already
built for its own feature (this screen is purely a UI over them — no new
storage of its own):
- 🖼 واترمارک پیش‌فرض — `services/watermark_service.py`'s
  `get_platform_default_status`/`set_platform_default_removed`/
  `set_platform_default_custom`.
- 🧹 قواعد پیش‌فرض پاکسازی کپشن — `services/template_service.py`'s
  `is_caption_defaults_platform_disabled`/
  `set_caption_defaults_platform_disabled` (a single platform-wide
  switch over the whole `caption_rules.DEFAULT_GENERAL_RULES` bundle —
  see that module for why per-rule editing was left out of scope).
- 🎬 محتوای اینستاگرامی — `services/instagram_content_service.py`'s
  `get_platform_default_status`/`set_platform_default_removed`/
  `set_platform_default_custom`, once per kind.
- 🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی — `services/content_font_service.py`'s
  `get_font_status`/`set_custom_font`, once per weight (bold/medium/
  regular). Simpler than the two above: a font has no "remove the shipped
  default and show nothing" state, only "bundled Vazirmatn" (default) or
  "این آپلود جایگزین شود" (custom) — so there's no separate remove/restore
  pair, just replace/revert. Opening a weight's screen always shows a
  rendered sample of the currently-effective font + its real name first,
  with "change font" / "revert to default" below it.
"""

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import BufferedInputFile, CallbackQuery, FSInputFile, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, png_document_file_id, reply, send_preview_document
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import PlatformUserDefaults
from dastyar.content import caption_rules
from dastyar.content.font_preview import font_display_name, render_font_sample
from dastyar.i18n import all_variants, t
from dastyar.services import content_font_service, instagram_content_service, template_service, watermark_service

router = Router(name="platform_admin_user_defaults")

_KIND_NAME_KEY = {
    "story_single": "ig.kind.story_single",
    "story_digest": "ig.kind.story_digest",
    "video_cover": "ig.kind.video_cover",
    "post_single": "ig.kind.post_single",
    "post_multi": "ig.kind.post_multi",
}

_FONT_WEIGHT_NAME_KEY = {
    "bold": "padmin.font_weight.bold",
    "medium": "padmin.font_weight.medium",
    "regular": "padmin.font_weight.regular",
}

_FONT_FILE_EXTENSIONS = (".ttf", ".otf")


async def on_user_defaults_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("platform.settings")
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.userdefaults_watermark_button", ctx.language), callback_data="padmin:ud_watermark")],
        [InlineKeyboardButton(text=t("padmin.userdefaults_instagram_button", ctx.language), callback_data="padmin:ud_instagram")],
        [InlineKeyboardButton(text=t("padmin.userdefaults_fonts_button", ctx.language), callback_data="padmin:ud_fonts")],
        [InlineKeyboardButton(text=t("padmin.userdefaults_cleanup_button", ctx.language), callback_data="padmin:ud_cleanup")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")],
    ])
    await reply(event, t("padmin.userdefaults_menu_title", ctx.language), reply_markup=kb)


router.callback_query(lambda c: c.data == "padmin:userdefaults")(on_user_defaults_menu)
router.message(F.text.in_(all_variants("padmin.menu.user_defaults")))(on_user_defaults_menu)


# --- 🖼 واترمارک پیش‌فرض ---

def _watermark_status_key(status: dict) -> str:
    if status["custom_file_id"]:
        return "padmin.userdefaults_status_custom"
    if status["removed"]:
        return "padmin.userdefaults_status_removed"
    return "padmin.userdefaults_status_default"


def _watermark_keyboard(status: dict, lang: str) -> InlineKeyboardMarkup:
    rows = []
    if status["removed"]:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_restore_button", lang), callback_data="padmin:udwm_restore")])
    else:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_remove_button", lang), callback_data="padmin:udwm_remove")])
    rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_replace_button", lang), callback_data="padmin:udwm_replace")])
    if status["custom_file_id"]:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_revert_button", lang), callback_data="padmin:udwm_revert")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:userdefaults")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _render_watermark_screen(session: AsyncSession, lang: str) -> tuple[str, InlineKeyboardMarkup]:
    status = await watermark_service.get_platform_default_status(session)
    text = f"{t('padmin.userdefaults_watermark_button', lang)}\n\n{t(_watermark_status_key(status), lang)}"
    return text, _watermark_keyboard(status, lang)


@router.callback_query(lambda c: c.data == "padmin:ud_watermark")
async def on_watermark_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    text, kb = await _render_watermark_screen(session, ctx.language)
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:udwm_remove")
async def on_watermark_remove(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await watermark_service.set_platform_default_removed(session, True)
    text, kb = await _render_watermark_screen(session, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_removed_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:udwm_restore")
async def on_watermark_restore(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await watermark_service.set_platform_default_removed(session, False)
    text, kb = await _render_watermark_screen(session, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_restored_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:udwm_revert")
async def on_watermark_revert(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await watermark_service.set_platform_default_custom(session, None)
    text, kb = await _render_watermark_screen(session, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_reverted_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:udwm_replace")
async def on_watermark_replace_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    status = await watermark_service.get_platform_default_status(session)
    await state.set_state(PlatformUserDefaults.waiting_watermark_upload)
    kb = back_button("padmin:ud_watermark", ctx.language)
    # One message — current logo + the ask-for-a-new-one prompt + the
    # back button all together, not a preview followed moments later by
    # a second, separate message (no real chance to look at the current
    # logo before the next message landed right on top of it).
    caption = f"{t('padmin.userdefaults_current_watermark_caption', ctx.language)}\n\n{t('padmin.userdefaults_ask_watermark_upload', ctx.language)}"
    sent_preview = False
    if status["custom_file_id"]:
        sent_preview = await send_preview_document(callback.message, status["custom_file_id"], caption, reply_markup=kb)
    elif not status["removed"]:
        try:
            await callback.message.answer_document(FSInputFile(watermark_service.DEFAULT_LOGO_PATH), caption=caption, reply_markup=kb)
            sent_preview = True
        except Exception:
            pass
    if not sent_preview:
        await callback.message.answer(t("padmin.userdefaults_ask_watermark_upload", ctx.language), reply_markup=kb)


@router.message(PlatformUserDefaults.waiting_watermark_upload)
async def on_watermark_upload_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.settings")
    file_id = png_document_file_id(message)
    if not file_id:
        await message.answer(t("padmin.userdefaults_invalid_watermark_upload", ctx.language))
        return
    await watermark_service.set_platform_default_custom(session, file_id)
    await state.set_state(None)
    text, kb = await _render_watermark_screen(session, ctx.language)
    await message.answer(f"{t('padmin.userdefaults_replaced_msg', ctx.language)}\n\n{text}", reply_markup=kb)


# --- 🎬 محتوای اینستاگرامی (۵ نوع) ---

@router.callback_query(lambda c: c.data == "padmin:ud_instagram")
async def on_instagram_list(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    rows = [
        [InlineKeyboardButton(text=t(_KIND_NAME_KEY[kind], ctx.language), callback_data=f"padmin:udig_kind:{kind}")]
        for kind in instagram_content_service.KINDS
    ]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:userdefaults")])
    await callback.message.answer(t("padmin.userdefaults_instagram_button", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


def _instagram_status_key(status: dict) -> str:
    if status["custom_file_id"]:
        return "padmin.userdefaults_status_custom"
    if status["removed"]:
        return "padmin.userdefaults_status_removed"
    return "padmin.userdefaults_status_default"


def _instagram_kind_keyboard(kind: str, status: dict, lang: str) -> InlineKeyboardMarkup:
    rows = []
    if status["removed"]:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_restore_button", lang), callback_data=f"padmin:udig_restore:{kind}")])
    else:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_remove_button", lang), callback_data=f"padmin:udig_remove:{kind}")])
    rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_replace_button", lang), callback_data=f"padmin:udig_replace:{kind}")])
    if status["custom_file_id"]:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_revert_button", lang), callback_data=f"padmin:udig_revert:{kind}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:ud_instagram")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _render_instagram_kind_screen(session: AsyncSession, kind: str, lang: str) -> tuple[str, InlineKeyboardMarkup]:
    status = await instagram_content_service.get_platform_default_status(session, kind)
    text = f"{t(_KIND_NAME_KEY[kind], lang)}\n\n{t(_instagram_status_key(status), lang)}"
    return text, _instagram_kind_keyboard(kind, status, lang)


@router.callback_query(lambda c: c.data.startswith("padmin:udig_kind:"))
async def on_instagram_kind_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    kind = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    text, kb = await _render_instagram_kind_screen(session, kind, ctx.language)
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:udig_remove:"))
async def on_instagram_kind_remove(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    kind = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await instagram_content_service.set_platform_default_removed(session, kind, True)
    text, kb = await _render_instagram_kind_screen(session, kind, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_removed_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:udig_restore:"))
async def on_instagram_kind_restore(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    kind = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await instagram_content_service.set_platform_default_removed(session, kind, False)
    text, kb = await _render_instagram_kind_screen(session, kind, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_restored_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:udig_revert:"))
async def on_instagram_kind_revert(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    kind = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await instagram_content_service.set_platform_default_custom(session, kind, None)
    text, kb = await _render_instagram_kind_screen(session, kind, ctx.language)
    await callback.message.answer(f"{t('padmin.userdefaults_reverted_msg', ctx.language)}\n\n{text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:udig_replace:"))
async def on_instagram_kind_replace_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    kind = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if kind not in instagram_content_service.KINDS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await state.update_data(udig_kind=kind)
    await state.set_state(PlatformUserDefaults.waiting_instagram_upload)
    await callback.message.answer(t("padmin.userdefaults_ask_instagram_upload", ctx.language), reply_markup=back_button(f"padmin:udig_kind:{kind}", ctx.language))


@router.message(PlatformUserDefaults.waiting_instagram_upload)
async def on_instagram_upload_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.settings")
    data = await state.get_data()
    kind = data.get("udig_kind")
    if kind not in instagram_content_service.KINDS:
        await state.set_state(None)
        await message.answer(t("common.not_found", ctx.language))
        return
    if not message.photo:
        await message.answer(t("padmin.userdefaults_invalid_upload", ctx.language))
        return
    await instagram_content_service.set_platform_default_custom(session, kind, message.photo[-1].file_id)
    await state.set_state(None)
    text, kb = await _render_instagram_kind_screen(session, kind, ctx.language)
    await message.answer(f"{t('padmin.userdefaults_replaced_msg', ctx.language)}\n\n{text}", reply_markup=kb)


# --- 🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی (۳ وزن) ---

@router.callback_query(lambda c: c.data == "padmin:ud_fonts")
async def on_fonts_list(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    rows = [
        [InlineKeyboardButton(text=t(_FONT_WEIGHT_NAME_KEY[weight], ctx.language), callback_data=f"padmin:udfont_kind:{weight}")]
        for weight in content_font_service.FONT_WEIGHTS
    ]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:userdefaults")])
    await callback.message.answer(t("padmin.userdefaults_fonts_button", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


def _font_status_key(custom_file_id: str | None) -> str:
    return "padmin.userdefaults_status_custom" if custom_file_id else "padmin.userdefaults_status_default"


def _font_weight_keyboard(weight: str, custom_file_id: str | None, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=t("padmin.userdefaults_font_replace_button", lang), callback_data=f"padmin:udfont_replace:{weight}")]]
    if custom_file_id:
        rows.append([InlineKeyboardButton(text=t("padmin.userdefaults_revert_button", lang), callback_data=f"padmin:udfont_revert:{weight}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:ud_fonts")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _render_font_weight_screen(session: AsyncSession, weight: str, lang: str) -> tuple[str, InlineKeyboardMarkup]:
    status = await content_font_service.get_font_status(session)
    custom_file_id = status[weight]
    text = f"{t(_FONT_WEIGHT_NAME_KEY[weight], lang)}\n\n{t(_font_status_key(custom_file_id), lang)}"
    return text, _font_weight_keyboard(weight, custom_file_id, lang)


async def _current_platform_font_bytes(session: AsyncSession, weight: str) -> bytes | None:
    from dastyar.integrations.telegram_api import TelegramAPIError, download_file_bytes

    status = await content_font_service.get_font_status(session)
    custom_file_id = status[weight]
    if not custom_file_id:
        return None
    try:
        return await download_file_bytes(custom_file_id)
    except TelegramAPIError:
        return None  # falls back to the bundled font for the preview below


async def _show_font_weight_screen(message: Message, session: AsyncSession, weight: str, lang: str, *, prefix: str | None = None) -> None:
    """One single message — sample photo + status text (+ an optional
    confirmation prefix, e.g. "replaced"/"reverted") + the actual
    replace/revert buttons, all together — never a photo followed moments
    later by a second, separate text message. Two sequential messages
    gave no real chance to look at the sample before the next message
    landed right on top of it (regression reported after the previous
    round split them in two)."""
    custom_bytes = await _current_platform_font_bytes(session, weight)
    text, kb = await _render_font_weight_screen(session, weight, lang)
    if prefix:
        text = f"{prefix}\n\n{text}"
    try:
        sample_png = render_font_sample(weight, custom_bytes)
        name = font_display_name(weight, custom_bytes)
        caption = f"{t('padmin.userdefaults_current_font_caption', lang, name=name)}\n\n{text}"
        await message.answer_photo(BufferedInputFile(sample_png, filename="font_sample.png"), caption=caption, reply_markup=kb)
    except Exception:
        await message.answer(text, reply_markup=kb)  # best-effort preview only — never blocks the screen itself


@router.callback_query(lambda c: c.data.startswith("padmin:udfont_kind:"))
async def on_font_weight_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    weight = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if weight not in content_font_service.FONT_WEIGHTS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await _show_font_weight_screen(callback.message, session, weight, ctx.language)


@router.callback_query(lambda c: c.data.startswith("padmin:udfont_revert:"))
async def on_font_revert(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    weight = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await content_font_service.set_custom_font(session, weight, None)
    await _show_font_weight_screen(callback.message, session, weight, ctx.language, prefix=t("padmin.userdefaults_reverted_msg", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:udfont_replace:"))
async def on_font_replace_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    weight = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if weight not in content_font_service.FONT_WEIGHTS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return

    await state.update_data(udfont_weight=weight)
    await state.set_state(PlatformUserDefaults.waiting_font_upload)
    await callback.message.answer(t("padmin.userdefaults_ask_font_upload", ctx.language), reply_markup=back_button(f"padmin:udfont_kind:{weight}", ctx.language))


@router.message(PlatformUserDefaults.waiting_font_upload)
async def on_font_upload_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.settings")
    data = await state.get_data()
    weight = data.get("udfont_weight")
    if weight not in content_font_service.FONT_WEIGHTS:
        await state.set_state(None)
        await message.answer(t("common.not_found", ctx.language))
        return
    file_name = (message.document.file_name or "") if message.document else ""
    if not message.document or not file_name.lower().endswith(_FONT_FILE_EXTENSIONS):
        await message.answer(t("padmin.userdefaults_invalid_font_upload", ctx.language))
        return
    await content_font_service.set_custom_font(session, weight, message.document.file_id)
    await state.set_state(None)
    await _show_font_weight_screen(message, session, weight, ctx.language, prefix=t("padmin.userdefaults_replaced_msg", ctx.language))


# --- 🧹 پاکسازی پیش‌فرض متن (telegram_id/hashtag/link/hyperlink) ---
# Every "default/built-in rule" toggle lives here, under one roof: the
# OLD general-rules bundle ("🧹 قواعد پیش‌فرض پاکسازی کپشن" — used to be
# its own separate top-level button — `template_service.is_caption_
# defaults_platform_disabled`/`set_caption_defaults_platform_disabled`)
# plus the six named rules below (`caption_rules.DEFAULT_CLEANUP_RULE_
# KEYS`/`template_service.get_platform_cleanup_rules_config`).

def _cleanup_rule_rows(key: str, rule: dict, lang: str) -> list[list[InlineKeyboardButton]]:
    enabled = bool(rule.get("enabled"))
    scope = rule.get("scope", caption_rules.CLEANUP_SCOPE_LINE)
    status_text = t("cleanup.status_on", lang) if enabled else t("cleanup.status_off", lang)
    scope_text = t("cleanup.scope_match", lang) if scope == caption_rules.CLEANUP_SCOPE_MATCH else t("cleanup.scope_line", lang)
    return [
        [InlineKeyboardButton(text=status_text, callback_data=f"padmin:udcleanup_toggle:{key}"), InlineKeyboardButton(text=t(f"cleanup.rule.{key}", lang), callback_data=f"padmin:udcleanup_info:{key}")],
        [InlineKeyboardButton(text=scope_text, callback_data=f"padmin:udcleanup_scope:{key}"), InlineKeyboardButton(text=t("cleanup.scope_setting_label", lang), callback_data=f"padmin:udcleanup_info:{key}")],
    ]


def _cleanup_general_row(enabled: bool, lang: str) -> list[InlineKeyboardButton]:
    status_text = t("cleanup.status_on", lang) if enabled else t("cleanup.status_off", lang)
    return [InlineKeyboardButton(text=status_text, callback_data="padmin:udcleanup_general_toggle"), InlineKeyboardButton(text=t("cleanup.general_rule_label", lang), callback_data="padmin:udcleanup_general_info")]


def _cleanup_keyboard(config: dict, general_enabled: bool, lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = [_cleanup_general_row(general_enabled, lang)]
    for key in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        rows.extend(_cleanup_rule_rows(key, config.get(key) or {}, lang))
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:userdefaults")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _show_cleanup_screen(message: Message, session: AsyncSession, lang: str) -> None:
    config = await template_service.get_platform_cleanup_rules_config(session)
    general_enabled = not await template_service.is_caption_defaults_platform_disabled(session)
    await message.answer(t("padmin.userdefaults_cleanup_title", lang), reply_markup=_cleanup_keyboard(config, general_enabled, lang))


@router.callback_query(lambda c: c.data == "padmin:ud_cleanup")
async def on_cleanup_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await _show_cleanup_screen(callback.message, session, ctx.language)


@router.callback_query(lambda c: c.data == "padmin:udcleanup_general_toggle")
async def on_cleanup_general_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    currently_disabled = await template_service.is_caption_defaults_platform_disabled(session)
    await template_service.set_caption_defaults_platform_disabled(session, not currently_disabled)
    await _show_cleanup_screen(callback.message, session, ctx.language)


@router.callback_query(lambda c: c.data == "padmin:udcleanup_general_info")
async def on_cleanup_general_info(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await callback.answer(t("fmtrule.defaults_explainer", ctx.language), show_alert=True)


@router.callback_query(lambda c: c.data.startswith("padmin:udcleanup_toggle:"))
async def on_cleanup_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    config = await template_service.get_platform_cleanup_rules_config(session)
    currently_enabled = bool(config[key].get("enabled"))
    await template_service.set_platform_cleanup_rule(session, key, enabled=not currently_enabled)
    await _show_cleanup_screen(callback.message, session, ctx.language)


@router.callback_query(lambda c: c.data.startswith("padmin:udcleanup_scope:"))
async def on_cleanup_scope(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    config = await template_service.get_platform_cleanup_rules_config(session)
    current_scope = config[key].get("scope", caption_rules.CLEANUP_SCOPE_LINE)
    new_scope = caption_rules.CLEANUP_SCOPE_MATCH if current_scope == caption_rules.CLEANUP_SCOPE_LINE else caption_rules.CLEANUP_SCOPE_LINE
    await template_service.set_platform_cleanup_rule(session, key, scope=new_scope)
    await _show_cleanup_screen(callback.message, session, ctx.language)


@router.callback_query(lambda c: c.data.startswith("padmin:udcleanup_info:"))
async def on_cleanup_info(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await callback.answer(t(f"cleanup.rule_example.{key}", ctx.language), show_alert=True)
