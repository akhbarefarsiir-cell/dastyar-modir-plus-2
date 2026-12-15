"""Caption/formatting rule management (section 29) — the bot UI half of
`services/template_service.py`'s `*_formatting_rule` functions and the
`caption_rules.py` engine those rules feed into at publish time
(`workers/tasks.py::_build_caption`). Ported from Bot B's
`clean_caption.py` + `content_rules_manager.py`: back then rules lived in a
single global JSON file shared by every channel; here every rule is
Workspace-scoped from the start.

Five rule kinds are exposed (the three near-identical line-removal kinds —
link/signature/source — all collapse into one `CAPTION_LINE_REMOVAL`
wizard since they behave identically; Regex is kept as an "advanced"
option since a wrong pattern can silently eat whole captions).
"""

import regex
from aiogram import F, Router
from aiogram.filters import StateFilter
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import (
    BotEvent,
    reply,
    require_active_subscription,
    resolve_active_context,
)
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import AddFormattingRule
from dastyar.i18n import all_variants, t
from dastyar.models.enums import FormattingRuleKind
from dastyar.services import template_service

router = Router(name="formatting_rules")

_KIND_ORDER = [
    FormattingRuleKind.CAPTION_LINE_REMOVAL,
    FormattingRuleKind.TITLE_PHRASE_STRIP,
    FormattingRuleKind.CONTINUATION_LINK_REMOVAL,
    FormattingRuleKind.TITLE_EMOJI_RULE,
    FormattingRuleKind.REGEX_LINE_REMOVAL,
]


def _kind_label(kind: FormattingRuleKind, lang: str) -> str:
    return t(f"fmtrule.kind.{kind.value}", lang)


def _summarize(rule, lang: str) -> str:
    p = rule.payload
    if rule.kind == FormattingRuleKind.CAPTION_LINE_REMOVAL:
        return f'«{p.get("phrase", "")}» ({t("fmtrule.match_exact", lang) if p.get("match") == "exact" else t("fmtrule.match_contains", lang)})'
    if rule.kind == FormattingRuleKind.TITLE_PHRASE_STRIP:
        return f'«{p.get("phrase", "")}»'
    if rule.kind == FormattingRuleKind.CONTINUATION_LINK_REMOVAL:
        return f'«{p.get("phrase", "")}»'
    if rule.kind == FormattingRuleKind.TITLE_EMOJI_RULE:
        return f'«{p.get("phrase", "")}» → {p.get("emoji", "")} (اولویت {p.get("priority", 0)})'
    if rule.kind == FormattingRuleKind.REGEX_LINE_REMOVAL:
        return f'`{p.get("pattern", "")}`'
    return ""


def _list_back_target(channel_id: str | None) -> str:
    """Where the RULE LIST screen's own "back" button goes — its parent
    screen (the channel's own settings menu, or the main menu for the
    Workspace-wide list). Regression: this used to reuse `_rules_list_
    target` below, which is `chfmt:menu:{channel_id}` — the exact callback
    that renders THIS SAME list — so tapping "back" on the list itself just
    reopened the same list instead of going up a level.
    """
    return f"channel:view:{channel_id}" if channel_id else "menu:home"


def _rules_list_target(channel_id: str | None) -> str:
    """Where a screen NESTED under the rule list (a single rule's detail,
    or the "pick a kind" screen) goes back to — the list itself.
    """
    return f"chfmt:menu:{channel_id}" if channel_id else "menu:formatting_rules"


def _rules_list_text(lang: str) -> str:
    return t("fmtrule.list_title", lang)


def _rules_keyboard(rules, lang: str, *, channel_id: str | None = None) -> InlineKeyboardMarkup:
    """`channel_id` only decides the "back" target text here — every
    button's callback_data carries just the rule id. Telegram hard-caps
    callback_data at 64 bytes; a channel_id (36-char UUID) *and* a rule id
    (another 36-char UUID) together blow well past that, which used to
    make Telegram silently reject the whole sendMessage (the button
    "did nothing" when tapped). The channel this list belongs to is
    tracked in FSM state instead (`fmtrule_channel_id`, set by whichever
    entry point rendered this list — on_formatting_rules_menu for the
    Workspace-wide one, on_channel_formatting_menu for a Channel's own).

    The "قواعد پیش‌فرض عمومی" on/off toggle used to live here too — moved
    into `channel_cleanup_rules.py`'s "🧹 پاکسازی پیش‌فرض متن" screen,
    alongside the newer six named default rules, so every "default/
    built-in rule" toggle lives under one roof instead of being split
    across this screen (custom, user-authored rules) and that one.
    """
    rows = [
        [InlineKeyboardButton(text=f"{'✅' if r.is_active else '⛔️'} {_kind_label(r.kind, lang)} — {_summarize(r, lang)}"[:64], callback_data=f"fmtrule:view:{r.id}")]
        for r in rules
    ]
    rows.append([InlineKeyboardButton(text=t("fmtrule.new_button", lang), callback_data="fmtrule:new")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=_list_back_target(channel_id))])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_formatting_rules_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_active_subscription(event, session, ctx, message_key="fmtrule.need_subscription"):
        return
    await state.update_data(fmtrule_channel_id=None)
    rules = await template_service.list_formatting_rules(session, ctx, active_only=False)
    await reply(event, _rules_list_text(ctx.language), reply_markup=_rules_keyboard(rules, ctx.language))


router.callback_query(lambda c: c.data == "menu:formatting_rules")(on_formatting_rules_menu)
router.message(F.text.in_(all_variants("menu.formatting_rules")))(on_formatting_rules_menu)


@router.callback_query(lambda c: c.data.startswith("fmtrule:view:"))
async def on_view_rule(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    rule_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    ctx = await resolve_active_context(session, callback, state)
    rule = await template_service.get_formatting_rule(session, ctx, rule_id)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("fmtrule.toggle_button", ctx.language), callback_data=f"fmtrule:toggle:{rule.id}")],
        [InlineKeyboardButton(text=t("fmtrule.delete_button", ctx.language), callback_data=f"fmtrule:delete:{rule.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=_rules_list_target(channel_id))],
    ])
    status = t("common.active", ctx.language) if rule.is_active else t("common.inactive", ctx.language)
    text = f"{_kind_label(rule.kind, ctx.language)}\n{_summarize(rule, ctx.language)}\n{status}"
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("fmtrule:toggle:"))
async def on_toggle_rule(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    rule_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    ctx = await resolve_active_context(session, callback, state)
    rule = await template_service.get_formatting_rule(session, ctx, rule_id)
    await template_service.set_formatting_rule_active(session, ctx, rule_id, not rule.is_active)
    rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel_id, active_only=False)
    await callback.message.answer(_rules_list_text(ctx.language), reply_markup=_rules_keyboard(rules, ctx.language, channel_id=channel_id))


@router.callback_query(lambda c: c.data.startswith("fmtrule:delete:"))
async def on_delete_rule(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    rule_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    ctx = await resolve_active_context(session, callback, state)
    await template_service.delete_formatting_rule(session, ctx, rule_id)
    rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel_id, active_only=False)
    await callback.message.answer(t("fmtrule.deleted", ctx.language), reply_markup=_rules_keyboard(rules, ctx.language, channel_id=channel_id))


def _fmtrule_cancel_kb(channel_id: str | None, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data="fmtrule:cancelnew")]])


@router.callback_query(lambda c: c.data == "fmtrule:cancelnew")
async def on_new_rule_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    ctx = await resolve_active_context(session, callback, state)
    await state.set_state(None)
    rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel_id, active_only=False)
    await callback.message.answer(_rules_list_text(ctx.language), reply_markup=_rules_keyboard(rules, ctx.language, channel_id=channel_id))


@router.callback_query(lambda c: c.data == "fmtrule:new")
async def on_new_rule_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    ctx = await resolve_active_context(session, callback, state)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=_kind_label(k, ctx.language), callback_data=f"fmtrule:kind:{k.value}")] for k in _KIND_ORDER
    ] + [[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=_rules_list_target(channel_id))]])
    # Each kind's own example (before → after) so a rule can be picked with
    # a real sense of what it does, not just its one-line label.
    descriptions = "\n\n".join(f"{_kind_label(k, ctx.language)}\n{t(f'fmtrule.kind_example.{k.value}', ctx.language)}" for k in _KIND_ORDER)
    await callback.message.answer(f"{t('fmtrule.pick_kind', ctx.language)}\n\n{descriptions}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("fmtrule:kind:"))
async def on_kind_selected(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    channel_id = data.get("fmtrule_channel_id")
    kind = FormattingRuleKind(callback.data.split(":", 2)[2])
    await state.update_data(rule_kind=kind.value)

    if kind == FormattingRuleKind.REGEX_LINE_REMOVAL:
        await state.set_state(AddFormattingRule.waiting_pattern)
        await callback.message.answer(t("fmtrule.ask_pattern", ctx.language), reply_markup=_fmtrule_cancel_kb(channel_id, ctx.language))
        return

    await state.set_state(AddFormattingRule.waiting_phrase)
    await callback.message.answer(t(f"fmtrule.ask_phrase.{kind.value}", ctx.language), reply_markup=_fmtrule_cancel_kb(channel_id, ctx.language))


async def _finish_rule(event: BotEvent, session: AsyncSession, state: FSMContext, ctx, payload: dict) -> None:
    data = await state.get_data()
    kind = FormattingRuleKind(data["rule_kind"])
    channel_id = data.get("fmtrule_channel_id")
    await template_service.create_formatting_rule(session, ctx, kind=kind, payload=payload, channel_id=channel_id)
    await state.set_state(None)
    rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel_id, active_only=False)
    await reply(event, t("fmtrule.created", ctx.language), reply_markup=_rules_keyboard(rules, ctx.language, channel_id=channel_id))


@router.message(AddFormattingRule.waiting_phrase)
async def on_phrase(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    phrase = message.text.strip()
    await state.update_data(phrase=phrase)
    data = await state.get_data()
    kind = FormattingRuleKind(data["rule_kind"])
    channel_id = data.get("fmtrule_channel_id")

    if kind == FormattingRuleKind.CAPTION_LINE_REMOVAL:
        kb = InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text=t("fmtrule.match_exact", ctx.language), callback_data="fmtrule:match:exact")],
            [InlineKeyboardButton(text=t("fmtrule.match_contains", ctx.language), callback_data="fmtrule:match:contains")],
            [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="fmtrule:cancelnew")],
        ])
        await state.set_state(AddFormattingRule.waiting_match_type)
        await message.answer(t("fmtrule.ask_match_type", ctx.language), reply_markup=kb)
    elif kind == FormattingRuleKind.TITLE_EMOJI_RULE:
        await state.set_state(AddFormattingRule.waiting_emoji)
        await message.answer(t("fmtrule.ask_emoji", ctx.language), reply_markup=_fmtrule_cancel_kb(channel_id, ctx.language))
    else:  # TITLE_PHRASE_STRIP, CONTINUATION_LINK_REMOVAL — phrase is the whole payload
        await _finish_rule(message, session, state, ctx, {"phrase": phrase})


@router.callback_query(StateFilter(AddFormattingRule.waiting_match_type), F.data.startswith("fmtrule:match:"))
async def on_match_type(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    match_type = callback.data.split(":", 2)[2]
    data = await state.get_data()
    await _finish_rule(callback, session, state, ctx, {"phrase": data["phrase"], "match": match_type})


@router.message(AddFormattingRule.waiting_emoji)
async def on_emoji(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    await state.update_data(emoji=message.text.strip())
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("fmtrule.emoji_match_starts_with", ctx.language), callback_data="fmtrule:emojimatch:starts_with")],
        [InlineKeyboardButton(text=t("fmtrule.emoji_match_contains", ctx.language), callback_data="fmtrule:emojimatch:contains")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="fmtrule:cancelnew")],
    ])
    await state.set_state(AddFormattingRule.waiting_match_type)
    await message.answer(t("fmtrule.ask_emoji_match", ctx.language), reply_markup=kb)


@router.callback_query(StateFilter(AddFormattingRule.waiting_match_type), F.data.startswith("fmtrule:emojimatch:"))
async def on_emoji_match_type(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    match_type = callback.data.split(":", 2)[2]
    await state.update_data(emoji_match=match_type)
    await state.set_state(AddFormattingRule.waiting_priority)
    data = await state.get_data()
    await callback.message.answer(t("fmtrule.ask_priority", ctx.language), reply_markup=_fmtrule_cancel_kb(data.get("fmtrule_channel_id"), ctx.language))


@router.message(AddFormattingRule.waiting_priority)
async def on_priority(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    text = message.text.strip()
    data = await state.get_data()
    if text == "-":
        priority = 0
    elif text.lstrip("-").isdigit():
        priority = int(text)
    else:
        await message.answer(t("fmtrule.invalid_priority", ctx.language), reply_markup=_fmtrule_cancel_kb(data.get("fmtrule_channel_id"), ctx.language))
        return

    data = await state.get_data()
    payload = {"phrase": data["phrase"], "emoji": data["emoji"], "match": data["emoji_match"], "priority": priority}
    await _finish_rule(message, session, state, ctx, payload)


@router.message(AddFormattingRule.waiting_pattern)
async def on_pattern(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    pattern = message.text.strip()
    data = await state.get_data()
    try:
        regex.compile(pattern)
    except regex.error:
        await message.answer(t("fmtrule.invalid_pattern", ctx.language), reply_markup=_fmtrule_cancel_kb(data.get("fmtrule_channel_id"), ctx.language))
        return
    await _finish_rule(message, session, state, ctx, {"pattern": pattern})
