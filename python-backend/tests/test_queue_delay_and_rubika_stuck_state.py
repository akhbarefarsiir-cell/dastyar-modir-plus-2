"""Four fixes from the same round of live-usage reports:

- The per-channel Rubika-link wizard (channel_settings.py) used to leave
  the FSM permanently stuck in "waiting for token" after a failed
  connection test — every later message, including unrelated content, got
  swallowed as another token attempt and failed again, forever, unless the
  user happened to type an exact recognized menu button or command.
  Failure now always clears the state and offers an explicit retry/cancel
  choice instead.
- The recurring-content day picker now renders in Persian-week order
  (شنبه..جمعه), not Python's Monday-first weekday() order.
- "زمان‌دار" (SCHEDULED) queue mode is now a fixed delay-from-arrival
  (minutes), with sample presets and a custom-number option, instead of a
  fixed hour-of-day.
- Inviting a workspace admin now takes a Telegram @username instead of a
  raw numeric id.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import admins, channel_settings
from dastyar.bot.states import ChannelRubikaSetup
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.enums import ScheduleMode
from dastyar.modules.telegram_rubika.rubika_client import RubikaAPIError, RubikaClient
from dastyar.services import module_service, workspace_service
from tests.conftest import make_workspace_with_owner


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


# --- Rubika stuck-state fix ---

@pytest.mark.asyncio
async def test_failed_rubika_connection_clears_state_and_offers_retry_or_cancel(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    monkeypatch.setattr(RubikaClient, "send_message", AsyncMock(side_effect=RubikaAPIError("INVALID_TOKEN", "bad token")))

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9301, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_rubika", True)

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(rub_channel_id=channel.id, rub_dest_name="D")
    await state.set_state(ChannelRubikaSetup.waiting_chat_id)

    await channel_settings.on_rubika_dest_chat_id(_message(owner.telegram_user_id, text="c1"), session, state)

    assert await state.get_state() is None  # no longer stuck
    markup = answer_mock.await_args.kwargs["reply_markup"]
    callback_datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chrub:retry:{channel.id}" in callback_datas
    assert f"chrub:cancelsetup:{channel.id}" in callback_datas

    # a message sent well after the failure (simulating "user walked away
    # and later just tried something else") no longer gets swallowed as
    # another connection attempt, because the state was already cleared
    # above — proven by the fact the state is None, which no
    # @router.message(...) state filter in this wizard would match anymore.


@pytest.mark.asyncio
async def test_rubika_retry_button_reruns_the_connection_test_with_data_intact(session, monkeypatch):
    """There's no token step to re-enter anymore — "🔄 تلاش دوباره" just
    re-runs the platform bot's connection test against the already-known
    chat_id (the fix here used to be: re-enter waiting_token; now it's:
    there's nothing to re-collect, only to retry).
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(RubikaClient, "send_message", send_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9302, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_rubika", True)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(rub_channel_id=channel.id, rub_dest_name="D", rub_dest_chat_id="c1")

    await channel_settings.on_rubika_retry(_callback(owner.telegram_user_id, f"chrub:retry:{channel.id}"), session, state)

    send_mock.assert_awaited_once()  # actually re-ran the test
    data = await state.get_data()
    assert data["rub_dest_name"] == "D"  # previously collected data survived
    assert data["rub_dest_chat_id"] == "c1"


@pytest.mark.asyncio
async def test_rubika_cancel_button_clears_state_and_returns_to_menu(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9303, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.set_state(ChannelRubikaSetup.waiting_chat_id)

    await channel_settings.on_rubika_cancel_setup(_callback(owner.telegram_user_id, f"chrub:cancelsetup:{channel.id}"), session, state)

    assert await state.get_state() is None
    answer_mock.assert_awaited()  # the Rubika menu re-rendered


# --- Persian-week day order ---

def test_recur_days_render_in_persian_week_order():
    assert channel_settings._WEEKDAY_KEYS == [5, 6, 0, 1, 2, 3, 4]
    labels = [t(f"content.recur_day.{d}", "fa") for d in channel_settings._WEEKDAY_KEYS]
    assert labels == ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"]


# --- SCHEDULED = delay-from-arrival, not fixed hour ---

@pytest.mark.asyncio
async def test_scheduled_mode_offers_delay_presets_and_custom_entry(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9304, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_queue_mode_selected(_callback(owner.telegram_user_id, f"chq:mode:{channel.id}:{ScheduleMode.SCHEDULED.value}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    callback_datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chq:delay:{channel.id}:2" in callback_datas  # a sample preset
    assert f"chq:delaycustom:{channel.id}" in callback_datas


@pytest.mark.asyncio
async def test_picking_a_delay_preset_stores_delay_minutes(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9305, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_queue_scheduled_delay(_callback(owner.telegram_user_id, f"chq:delay:{channel.id}:2"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.default_schedule_mode == ScheduleMode.SCHEDULED
    assert refreshed.default_schedule_config == {"delay_minutes": 2}


@pytest.mark.asyncio
async def test_custom_delay_entry_accepts_a_typed_number(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9306, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_queue_delay_custom_start(_callback(owner.telegram_user_id, f"chq:delaycustom:{channel.id}"), session, state)
    await channel_settings.on_queue_delay_custom_received(_message(owner.telegram_user_id, text="7"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.default_schedule_config == {"delay_minutes": 7}
    assert await state.get_state() is None


@pytest.mark.asyncio
async def test_custom_delay_entry_rejects_non_numeric_input(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9307, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(chq_channel_id=channel.id)

    await channel_settings.on_queue_delay_custom_received(_message(owner.telegram_user_id, text="not a number"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.default_schedule_config is None  # untouched


@pytest.mark.asyncio
async def test_ambient_content_published_with_the_configured_delay(session, monkeypatch):
    """The literal example given: pick 2 minutes, send the bot something,
    it should publish ~2 minutes later, not immediately and not at a fixed
    hour of day."""
    import datetime

    from dastyar.services import publishing_service, subscription_service

    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9308, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await workspace_service.set_channel_schedule(session, ctx, channel.id, ScheduleMode.SCHEDULED, {"delay_minutes": 2})
    await subscription_service.ensure_default_plans(session)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    from dastyar.bot.handlers.auto_publish import on_ambient_content

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    before = datetime.datetime.now(datetime.timezone.utc)
    await on_ambient_content(_message(owner.telegram_user_id, text="خبر فوری"), session, state)

    jobs = await publishing_service.list_jobs(session, ctx)
    assert len(jobs) == 1
    next_run_at = jobs[0].next_run_at
    if next_run_at.tzinfo is None:  # SQLite round-trip drops tzinfo; the column is always UTC
        next_run_at = next_run_at.replace(tzinfo=datetime.timezone.utc)
    delay = next_run_at - before
    assert datetime.timedelta(minutes=1, seconds=50) < delay < datetime.timedelta(minutes=2, seconds=10)


# --- admin invite by username ---

@pytest.mark.asyncio
async def test_inviting_an_admin_by_username_that_has_used_the_bot(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9309, name="WS")
    target = await workspace_service.get_or_create_user(session, telegram_user_id=9310, username="new_admin", full_name="New Admin")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await admins.on_invite_username(_message(owner.telegram_user_id, text="@new_admin"), session, state)

    data = await state.get_data()
    assert data["target_user_id"] == target.id
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert markup is not None  # role-picker shown


@pytest.mark.asyncio
async def test_inviting_an_admin_by_username_that_never_started_the_bot(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9311, name="WS")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await admins.on_invite_username(_message(owner.telegram_user_id, text="@nobody_here"), session, state)

    assert answer_mock.await_args.args[0] == t("admins.username_not_found", "fa", username="nobody_here")
    assert "target_user_id" not in await state.get_data()


@pytest.mark.asyncio
async def test_get_or_create_user_refreshes_a_changed_username(session):
    user = await workspace_service.get_or_create_user(session, telegram_user_id=9312, username="old_name", full_name="X")
    again = await workspace_service.get_or_create_user(session, telegram_user_id=9312, username="new_name", full_name="X")
    assert again.id == user.id
    assert again.username == "new_name"
    assert await workspace_service.get_user_by_username(session, "new_name") is not None
    assert await workspace_service.get_user_by_username(session, "old_name") is None
