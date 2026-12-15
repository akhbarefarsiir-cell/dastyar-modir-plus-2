""""🧹 پاکسازی پیش‌فرض متن" — every "default/built-in rule" toggle for a
channel lives here, under one roof: the OLD general-rules bundle
("قواعد پیش‌فرض عمومی" — bare trailing links/mentions, "ادامه مطلب"
phrases, "منبع:" lines — `services/template_service.py`'s
`is_caption_defaults_enabled`/`set_caption_defaults_enabled`, workspace-
scoped) plus the six named, fixed rules
(`content/caption_rules.py`'s `DEFAULT_CLEANUP_RULE_KEYS`: remove
Telegram IDs/hashtags/external+internal links/external+internal
hyperlinks), each individually toggleable per channel with its own
removal scope (whole line vs. just the matched text) — shown as a
button grid (status+label / scope+label per rule), the same shape as
the reference screenshots this was ported from. The general-rules row
used to live inside `formatting_rules.py`'s custom-rule screen; moved
here so that screen stays purely about rules a user authors themselves.

Independent of `formatting_rules.py`'s free-form `FormattingRule` CRUD
("🧹 پاکسازی و قالب‌مندی متن") — that lets a user author their own custom
rules; this is a fixed, named bundle a user just flips on/off, layered
channel-override-over-platform-default the same way as `chfont.py`'s own
per-channel font override (`services/template_service.py`'s
`channel_cleanup_rules_status`/`set_channel_cleanup_rule`/
`get_effective_cleanup_rules_config`).
"""

from aiogram import Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import resolve_active_context
from dastyar.content import caption_rules
from dastyar.i18n import t
from dastyar.services import template_service, workspace_service

router = Router(name="channel_cleanup_rules")


def _rule_rows(key: str, rule: dict, lang: str) -> list[list[InlineKeyboardButton]]:
    enabled = bool(rule.get("enabled"))
    scope = rule.get("scope", caption_rules.CLEANUP_SCOPE_LINE)
    status_text = t("cleanup.status_on", lang) if enabled else t("cleanup.status_off", lang)
    scope_text = t("cleanup.scope_match", lang) if scope == caption_rules.CLEANUP_SCOPE_MATCH else t("cleanup.scope_line", lang)
    return [
        [InlineKeyboardButton(text=status_text, callback_data=f"chcleanup:toggle:{key}"), InlineKeyboardButton(text=t(f"cleanup.rule.{key}", lang), callback_data=f"chcleanup:info:{key}")],
        [InlineKeyboardButton(text=scope_text, callback_data=f"chcleanup:scope:{key}"), InlineKeyboardButton(text=t("cleanup.scope_setting_label", lang), callback_data=f"chcleanup:info:{key}")],
    ]


def _general_row(enabled: bool, lang: str) -> list[InlineKeyboardButton]:
    status_text = t("cleanup.status_on", lang) if enabled else t("cleanup.status_off", lang)
    return [InlineKeyboardButton(text=status_text, callback_data="chcleanup:general_toggle"), InlineKeyboardButton(text=t("cleanup.general_rule_label", lang), callback_data="chcleanup:general_info")]


def _cleanup_keyboard(config: dict, general_enabled: bool, channel_id: str, lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = [_general_row(general_enabled, lang)]
    for key in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        rows.extend(_rule_rows(key, config.get(key) or {}, lang))
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _show_menu(message, session: AsyncSession, channel, workspace_id: str, lang: str) -> None:
    config = await template_service.get_effective_cleanup_rules_config(session, channel)
    general_enabled = await template_service.is_caption_defaults_enabled(session, workspace_id)
    text = t("chcleanup.title", lang, name=channel.name)
    await message.answer(text, reply_markup=_cleanup_keyboard(config, general_enabled, channel.id, lang))


@router.callback_query(lambda c: c.data.startswith("chcleanup:menu:"))
async def on_cleanup_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await state.update_data(chcleanup_channel_id=channel_id)
    await _show_menu(callback.message, session, channel, ctx.workspace_id, ctx.language)


@router.callback_query(lambda c: c.data.startswith("chcleanup:toggle:"))
async def on_cleanup_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    data = await state.get_data()
    channel_id = data.get("chcleanup_channel_id")
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    effective = await template_service.get_effective_cleanup_rules_config(session, channel)
    currently_enabled = bool((effective.get(key) or {}).get("enabled"))
    await template_service.set_channel_cleanup_rule(session, channel, key, enabled=not currently_enabled)
    await _show_menu(callback.message, session, channel, ctx.workspace_id, ctx.language)


@router.callback_query(lambda c: c.data.startswith("chcleanup:scope:"))
async def on_cleanup_scope(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    data = await state.get_data()
    channel_id = data.get("chcleanup_channel_id")
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    effective = await template_service.get_effective_cleanup_rules_config(session, channel)
    current_scope = (effective.get(key) or {}).get("scope", caption_rules.CLEANUP_SCOPE_LINE)
    new_scope = caption_rules.CLEANUP_SCOPE_MATCH if current_scope == caption_rules.CLEANUP_SCOPE_LINE else caption_rules.CLEANUP_SCOPE_LINE
    await template_service.set_channel_cleanup_rule(session, channel, key, scope=new_scope)
    await _show_menu(callback.message, session, channel, ctx.workspace_id, ctx.language)


@router.callback_query(lambda c: c.data.startswith("chcleanup:info:"))
async def on_cleanup_info(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if key not in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    await callback.answer(t(f"cleanup.rule_example.{key}", ctx.language), show_alert=True)


@router.callback_query(lambda c: c.data == "chcleanup:general_toggle")
async def on_cleanup_general_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    channel_id = data.get("chcleanup_channel_id")
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    currently_enabled = await template_service.is_caption_defaults_enabled(session, ctx.workspace_id)
    await template_service.set_caption_defaults_enabled(session, ctx.workspace_id, not currently_enabled)
    await _show_menu(callback.message, session, channel, ctx.workspace_id, ctx.language)


@router.callback_query(lambda c: c.data == "chcleanup:general_info")
async def on_cleanup_general_info(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await callback.answer(t("fmtrule.defaults_explainer", ctx.language), show_alert=True)
