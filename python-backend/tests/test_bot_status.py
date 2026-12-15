"""Regression/new-feature tests for "🚦 وضعیت ربات" (Bot Status): a
Platform Admin can temporarily lock the whole bot out for regular users
(maintenance mode — Platform Admins are always exempt, since someone has
to be able to turn it back off) and independently disable individual
user-facing sections, each showing users a clear "temporarily disabled"
message instead of silently doing nothing. Both support "right now" or
"scheduled N minutes from now" — evaluated at check time, no background
job needed to flip the switch.
"""

import datetime
from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channels
from dastyar.bot.handlers.common import require_section_enabled
from dastyar.bot.handlers.platform_admin import bot_status as padmin_bot_status
from dastyar.bot.middlewares import MaintenanceModeMiddleware
from dastyar.bot.states import BotStatusSchedule
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.services import bot_status_service, subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, *, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


# --- service layer ---

@pytest.mark.asyncio
async def test_maintenance_off_by_default(session):
    assert await bot_status_service.get_maintenance_state(session) is None
    assert await bot_status_service.is_maintenance_active(session) is False


@pytest.mark.asyncio
async def test_maintenance_immediate_is_active_right_away(session):
    await bot_status_service.set_maintenance(session, scheduled_at=None, message=None)
    assert await bot_status_service.is_maintenance_active(session) is True


@pytest.mark.asyncio
async def test_maintenance_scheduled_in_the_future_is_not_active_yet(session):
    future = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
    await bot_status_service.set_maintenance(session, scheduled_at=future, message=None)
    assert await bot_status_service.is_maintenance_active(session) is False


@pytest.mark.asyncio
async def test_maintenance_scheduled_in_the_past_is_active(session):
    past = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(minutes=1)
    await bot_status_service.set_maintenance(session, scheduled_at=past, message=None)
    assert await bot_status_service.is_maintenance_active(session) is True


@pytest.mark.asyncio
async def test_clear_maintenance_turns_it_off(session):
    await bot_status_service.set_maintenance(session, scheduled_at=None, message=None)
    await bot_status_service.clear_maintenance(session)
    assert await bot_status_service.is_maintenance_active(session) is False


@pytest.mark.asyncio
async def test_section_disable_immediate_and_scheduled(session):
    assert await bot_status_service.is_section_disabled(session, "channels") is False

    await bot_status_service.set_section_disabled(session, "channels", scheduled_at=None)
    assert await bot_status_service.is_section_disabled(session, "channels") is True
    assert await bot_status_service.is_section_disabled(session, "story") is False  # other sections untouched

    future = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
    await bot_status_service.set_section_disabled(session, "story", scheduled_at=future)
    assert await bot_status_service.is_section_disabled(session, "story") is False

    await bot_status_service.clear_section_disabled(session, "channels")
    assert await bot_status_service.is_section_disabled(session, "channels") is False


# --- entry-point guard ---

@pytest.mark.asyncio
async def test_require_section_enabled_blocks_a_disabled_section(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await bot_status_service.set_section_disabled(session, "channels", scheduled_at=None)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9401, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    proceed = await require_section_enabled(_message(owner.telegram_user_id), session, ctx, "channels")

    assert proceed is False
    assert answer_mock.await_args.args[0] == t("botstatus.section_disabled_message", "fa")


@pytest.mark.asyncio
async def test_channels_menu_actually_refuses_when_the_section_is_disabled(session, monkeypatch):
    """End to end through the real handler, not just the guard helper."""
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await bot_status_service.set_section_disabled(session, "channels", scheduled_at=None)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9402, name="WS")
    fsm = _fsm(owner.telegram_user_id)
    await fsm.update_data(workspace_id=workspace.id)

    await channels.on_channels_menu(_message(owner.telegram_user_id), session, fsm)

    assert answer_mock.await_args.args[0] == t("botstatus.section_disabled_message", "fa")


# --- maintenance middleware ---

@pytest.mark.asyncio
async def test_maintenance_middleware_blocks_a_regular_user(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await bot_status_service.set_maintenance(session, scheduled_at=None, message=None)
    handler = AsyncMock()

    message = _message(9403, text="/start")
    result = await MaintenanceModeMiddleware()(handler, message, {"session": session})

    assert result is None
    handler.assert_not_awaited()
    message.answer.assert_awaited_once_with(t("botstatus.maintenance_active_message", "fa"))


@pytest.mark.asyncio
async def test_maintenance_middleware_never_blocks_a_platform_admin(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await bot_status_service.set_maintenance(session, scheduled_at=None, message=None)
    admin_user = await make_platform_admin(session, telegram_user_id=9404)
    handler = AsyncMock(return_value="handled")

    result = await MaintenanceModeMiddleware()(handler, _message(admin_user.telegram_user_id, text="/start"), {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()


@pytest.mark.asyncio
async def test_maintenance_middleware_lets_everyone_through_when_off(session, monkeypatch):
    handler = AsyncMock(return_value="handled")
    result = await MaintenanceModeMiddleware()(handler, _message(9405, text="/start"), {"session": session})
    assert result == "handled"
    handler.assert_awaited_once()


@pytest.mark.asyncio
async def test_maintenance_middleware_respects_a_future_schedule(session, monkeypatch):
    future = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=1)
    await bot_status_service.set_maintenance(session, scheduled_at=future, message=None)
    handler = AsyncMock(return_value="handled")

    result = await MaintenanceModeMiddleware()(handler, _message(9406, text="/start"), {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()


# --- admin UI ---

@pytest.mark.asyncio
async def test_bot_status_menu_has_maintenance_and_sections_buttons(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9407)
    await padmin_bot_status.on_bot_status_menu(_message(admin_user.telegram_user_id), session, _fsm(admin_user.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert {"padmin:botstatus_maintenance", "padmin:botstatus_sections"} <= datas


@pytest.mark.asyncio
async def test_maintenance_screen_offers_immediate_and_schedule_when_off(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9408)
    await padmin_bot_status.on_maintenance_screen(_callback(admin_user.telegram_user_id, "padmin:botstatus_maintenance"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert t("padmin.maintenance_status_off", "fa") in text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:botstatus_now:maintenance" in datas
    assert "padmin:botstatus_schedule:maintenance" in datas


@pytest.mark.asyncio
async def test_enabling_maintenance_now_activates_it_immediately(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9409)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_bot_status.on_apply_now(_callback(admin_user.telegram_user_id, "padmin:botstatus_now:maintenance"), session, fsm)

    assert t("padmin.maintenance_enabled_now", "fa") in answer_mock.await_args.args[0]
    assert await bot_status_service.is_maintenance_active(session) is True


@pytest.mark.asyncio
async def test_the_confirmation_screen_carries_a_button_to_toggle_right_back(session, monkeypatch):
    """The exact behavior requested: after disabling, the admin should be
    able to re-enable with a click on the button shown right there —
    without navigating back to a different screen first — and the same
    is true in reverse.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9412)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_bot_status.on_apply_now(_callback(admin_user.telegram_user_id, "padmin:botstatus_now:maintenance"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:botstatus_enable:maintenance" in datas  # ready to flip back, right on this screen
    assert await bot_status_service.is_maintenance_active(session) is True

    # Tapping that exact button (as returned) turns it back off, and the
    # resulting screen once again offers the disable options.
    await padmin_bot_status.on_apply_enable(_callback(admin_user.telegram_user_id, "padmin:botstatus_enable:maintenance"), session, fsm)
    assert await bot_status_service.is_maintenance_active(session) is False
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:botstatus_now:maintenance" in datas


@pytest.mark.asyncio
async def test_section_confirmation_screen_also_carries_a_toggle_back_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9413)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_bot_status.on_apply_now(_callback(admin_user.telegram_user_id, "padmin:botstatus_now:section:story"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:botstatus_enable:section:story" in datas

    await padmin_bot_status.on_apply_enable(_callback(admin_user.telegram_user_id, "padmin:botstatus_enable:section:story"), session, fsm)
    assert await bot_status_service.is_section_disabled(session, "story") is False


@pytest.mark.asyncio
async def test_scheduling_maintenance_via_minutes_flow(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9410)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_bot_status.on_schedule_start(_callback(admin_user.telegram_user_id, "padmin:botstatus_schedule:maintenance"), session, fsm)
    assert await fsm.get_state() == BotStatusSchedule.waiting_minutes

    await padmin_bot_status.on_schedule_minutes(_message(admin_user.telegram_user_id, text="not-a-number"), session, fsm)
    assert await fsm.get_state() == BotStatusSchedule.waiting_minutes  # stays put on invalid input

    await padmin_bot_status.on_schedule_minutes(_message(admin_user.telegram_user_id, text="30"), session, fsm)
    assert await fsm.get_state() is None

    state = await bot_status_service.get_maintenance_state(session)
    assert state is not None
    assert await bot_status_service.is_maintenance_active(session) is False  # not due for 30 more minutes


@pytest.mark.asyncio
async def test_disabling_and_reenabling_a_section_via_the_admin_ui(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9411)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_bot_status.on_sections_list(_callback(admin_user.telegram_user_id, "padmin:botstatus_sections"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:botstatus_target:section:channels" in datas

    await padmin_bot_status.on_apply_now(_callback(admin_user.telegram_user_id, "padmin:botstatus_now:section:channels"), session, fsm)
    assert await bot_status_service.is_section_disabled(session, "channels") is True

    await padmin_bot_status.on_apply_enable(_callback(admin_user.telegram_user_id, "padmin:botstatus_enable:section:channels"), session, fsm)
    assert await bot_status_service.is_section_disabled(session, "channels") is False
