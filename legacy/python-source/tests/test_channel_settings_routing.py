"""Regression tests for a real live-usage bug: several per-channel-settings
callback_data strings embedded BOTH a channel id and a second id (a
template/destination/rule id) — two 36-char UUIDs together exceed
Telegram's hard 64-byte callback_data limit, so Telegram silently rejected
the whole `sendMessage` and the button "did nothing" when tapped in
production (user report: adding a caption-cleanup rule / picking a
signature never worked).

These tests exercise the actual handler functions (not just the service
layer, which the original Phase 2 test suite already covered and which
never would have caught this class of bug) end-to-end through FSM state,
the same way aiogram's dispatcher would call them.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_settings, formatting_rules
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, FormattingRuleKind
from dastyar.services import module_service, subscription_service, template_service, workspace_service
from tests.conftest import make_workspace_with_owner

MAX_CALLBACK_DATA_BYTES = 64


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _assert_all_callback_data_fit(markup) -> None:
    for row in markup.inline_keyboard:
        for button in row:
            if button.callback_data is not None:
                size = len(button.callback_data.encode("utf-8"))
                assert size <= MAX_CALLBACK_DATA_BYTES, f"callback_data too long ({size} bytes): {button.callback_data!r}"


@pytest.mark.asyncio
async def test_signature_add_change_delete_all_work_end_to_end(session, monkeypatch):
    """The signature screen replaced "pick one of your Templates" (which had
    no way to add a signature until a Template already existed elsewhere)
    with a direct add/change/delete flow on the Channel's own signature_text.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8301, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    # no signature yet -> only "add" is offered
    await channel_settings.on_signature_menu(_callback(owner.telegram_user_id, f"chsig:menu:{channel.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    callback_datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chsig:add:{channel.id}" in callback_datas
    assert not any(cd and cd.startswith("chsig:clear:") for cd in callback_datas)

    # add
    await channel_settings.on_signature_add_start(_callback(owner.telegram_user_id, f"chsig:add:{channel.id}"), session, state)
    await channel_settings.on_signature_text_received(_message(owner.telegram_user_id, text="امضای من"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text == "امضای من"

    # now signature exists -> "change" and "delete" are offered instead of "add"
    await channel_settings.on_signature_menu(_callback(owner.telegram_user_id, f"chsig:menu:{channel.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    callback_datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chsig:add:{channel.id}" in callback_datas  # same callback_data drives "change" too
    assert f"chsig:clear:{channel.id}" in callback_datas

    # change (overwrite)
    await channel_settings.on_signature_add_start(_callback(owner.telegram_user_id, f"chsig:add:{channel.id}"), session, state)
    await channel_settings.on_signature_text_received(_message(owner.telegram_user_id, text="امضای جدید"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text == "امضای جدید"

    # delete
    await channel_settings.on_signature_clear(_callback(owner.telegram_user_id, f"chsig:clear:{channel.id}"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text is None


@pytest.mark.asyncio
async def test_rubika_pick_button_fits_in_callback_data_and_still_targets_the_right_channel(session, monkeypatch):
    from dastyar.modules.telegram_rubika import service as rubika_service

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8302, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_rubika", True)
    destination = await rubika_service.create_destination(session, ctx, name="D1", rubika_chat_id="c1", bot_token_ref="tok")

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_rubika_menu(_callback(owner.telegram_user_id, f"chrub:menu:{channel.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    pick_button = next(b for row in markup.inline_keyboard for b in row if b.callback_data and b.callback_data.startswith("chrub:pick:"))
    assert pick_button.callback_data == f"chrub:pick:{destination.id}"

    await channel_settings.on_rubika_pick(_callback(owner.telegram_user_id, pick_button.callback_data), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.rubika_destination_id == destination.id


@pytest.mark.asyncio
async def test_bale_pick_button_fits_in_callback_data_and_still_targets_the_right_channel(session, monkeypatch):
    from dastyar.modules.telegram_bale import service as bale_service

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8305, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_bale", True)
    destination = await bale_service.create_destination(session, ctx, name="D1", chat_id="c1", bot_token_ref="tok")

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_bale_menu(_callback(owner.telegram_user_id, f"chbale:menu:{channel.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    pick_button = next(b for row in markup.inline_keyboard for b in row if b.callback_data and b.callback_data.startswith("chbale:pick:"))
    assert pick_button.callback_data == f"chbale:pick:{destination.id}"

    await channel_settings.on_bale_pick(_callback(owner.telegram_user_id, pick_button.callback_data), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.bale_destination_id == destination.id


@pytest.mark.asyncio
async def test_eitaa_pick_button_fits_in_callback_data_and_still_targets_the_right_channel(session, monkeypatch):
    from dastyar.modules.telegram_eitaa import service as eitaa_service

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8306, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_eitaa", True)
    destination = await eitaa_service.create_destination(session, ctx, name="D1", chat_id="c1", bot_token_ref="bot1:tok")

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_eitaa_menu(_callback(owner.telegram_user_id, f"cheitaa:menu:{channel.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    pick_button = next(b for row in markup.inline_keyboard for b in row if b.callback_data and b.callback_data.startswith("cheitaa:pick:"))
    assert pick_button.callback_data == f"cheitaa:pick:{destination.id}"

    await channel_settings.on_eitaa_pick(_callback(owner.telegram_user_id, pick_button.callback_data), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.eitaa_destination_id == destination.id


@pytest.mark.asyncio
async def test_adding_a_caption_rule_from_a_channels_own_settings_screen_scopes_it_to_that_channel(session, monkeypatch):
    """Regression: `on_channel_formatting_menu` rendered the channel's rule
    list but never told `formatting_rules.py`'s shared handlers which
    channel was active — `on_new_rule_start`/`_finish_rule` read
    `fmtrule_channel_id` from FSM state, so a rule added from a Channel's
    own "پاکسازی کپشن" screen silently became workspace-wide instead of
    channel-scoped.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8303, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_channel_formatting_menu(_callback(owner.telegram_user_id, f"chfmt:menu:{channel.id}"), session, state)
    assert (await state.get_data())["fmtrule_channel_id"] == channel.id

    await formatting_rules.on_new_rule_start(_callback(owner.telegram_user_id, "fmtrule:new"), session, state)
    await formatting_rules.on_kind_selected(_callback(owner.telegram_user_id, f"fmtrule:kind:{FormattingRuleKind.TITLE_PHRASE_STRIP.value}"), session, state)

    msg = _message(owner.telegram_user_id, text="[حذف من]")
    await formatting_rules.on_phrase(msg, session, state)

    channel_rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel.id, active_only=False)
    workspace_rules = await template_service.list_formatting_rules(session, ctx, active_only=False)
    assert len(channel_rules) == 1
    assert channel_rules[0].payload == {"phrase": "[حذف من]"}
    assert workspace_rules == []  # must not have leaked into the workspace-wide list


@pytest.mark.asyncio
async def test_workspace_wide_formatting_menu_still_has_no_channel_id_in_view_buttons(session, monkeypatch):
    """Sanity check that the fix (moving channel_id into FSM state) didn't
    break the plain, non-channel-scoped rule list — its "view" buttons must
    stay short too.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8304, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await template_service.create_formatting_rule(session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "x"})
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await formatting_rules.on_formatting_rules_menu(_message(owner.telegram_user_id), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
