"""Real user report: subscription expiry dates showed Gregorian instead
of Jalali/Shamsi in "📊 وضعیت اعتبار" and elsewhere they're shown to a
workspace or a Platform Admin.
"""

import datetime
from unittest.mock import AsyncMock

import jdatetime
import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import subscription
from dastyar.bot.handlers.platform_admin import users as padmin_users
from dastyar.core.tenant import resolve_tenant_context
from dastyar.services import subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _no_gregorian_yyyy_mm_dd(text: str) -> bool:
    """A real Gregorian year (20xx) with dashes never appears once the fix
    is in — the Jalali equivalent uses `/` and a 14xx year."""
    import re
    return re.search(r"20\d\d-\d\d-\d\d", text) is None


@pytest.mark.asyncio
async def test_credit_status_screen_shows_jalali_not_gregorian(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9701, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_subscription_menu(_callback(owner.telegram_user_id, "menu:subscription"), session, fsm)

    text = answer_mock.await_args.args[0]
    assert _no_gregorian_yyyy_mm_dd(text)
    assert "14" in text  # a Jalali year (140x) is present somewhere in the expiry


@pytest.mark.asyncio
async def test_free_trial_direct_activation_shows_jalali(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9702, name="WS")
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_trial_direct(_message(owner.telegram_user_id), session, fsm)

    texts = [c.args[0] for c in answer_mock.await_args_list if c.args]
    assert any(_no_gregorian_yyyy_mm_dd(t) and "14" in t for t in texts)


@pytest.mark.asyncio
async def test_free_trial_button_activation_shows_jalali(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9703, name="WS")
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_pay_free(_callback(owner.telegram_user_id, "sub:pay:free"), session, fsm)

    text = TgMessage.answer.await_args.args[0]
    assert _no_gregorian_yyyy_mm_dd(text)
    assert "14" in text


@pytest.mark.asyncio
async def test_platform_admin_workspace_detail_shows_jalali(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9704, name="WS")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    admin_user = await make_platform_admin(session, telegram_user_id=9705)
    fsm = await _fsm(None, user_id=admin_user.telegram_user_id)

    await padmin_users.on_view_workspace(_callback(admin_user.telegram_user_id, f"padmin:view_ws:{workspace.id}"), session, fsm)

    text = answer_mock.await_args.args[0]
    assert _no_gregorian_yyyy_mm_dd(text)
    assert "14" in text


def test_format_jalali_date_converts_correctly():
    # 2026-01-02 Gregorian is 1404-10-12 Jalali.
    value = datetime.datetime(2026, 1, 2, 10, 30, tzinfo=datetime.timezone.utc)
    assert subscription._format_jalali_date(value) == "1404/10/12"
    assert subscription._format_jalali_datetime(value) == "1404/10/12 10:30"
