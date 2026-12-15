"""Regression tests for the Platform Admin "👤 کاربران" section, enriched
after a user report + explicit request: search users by name, and let an
admin restrict (suspend, already existed) or delete a user. A hard row
delete is deliberately never offered — User rows are referenced by
Payment/Workspace/AuditLog/force-subscription foreign keys, so "delete"
here means anonymize the identifying fields and suspend bot access
(`platform_admin_service.delete_user`), never a destructive DB row delete.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser
from sqlalchemy import select

from dastyar.bot.handlers.platform_admin import users as padmin_users
from dastyar.bot.states import SearchUser
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.enums import UserStatus
from dastyar.models.platform import User
from dastyar.services import workspace_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


async def _make_regular_user(session, *, telegram_user_id: int, username: str | None = None, full_name: str | None = None) -> User:
    user = User(telegram_user_id=telegram_user_id, username=username, full_name=full_name)
    session.add(user)
    await session.flush()
    return user


# --- search ---

@pytest.mark.asyncio
async def test_users_list_includes_a_search_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9701)
    await padmin_users.on_users(_message(admin_user.telegram_user_id), session, _fsm(admin_user.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:user_search" in datas


@pytest.mark.asyncio
async def test_search_finds_a_user_by_partial_username(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9702)
    target = await _make_regular_user(session, telegram_user_id=9703, username="ali_reza_shop")
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(SearchUser.waiting_query)

    await padmin_users.on_search_user_query(_message(admin_user.telegram_user_id, "ali_reza"), session, fsm)

    assert await fsm.get_state() is None
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:user:{target.id}" in datas


@pytest.mark.asyncio
async def test_search_with_no_matches_shows_a_clear_message(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9704)
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(SearchUser.waiting_query)

    await padmin_users.on_search_user_query(_message(admin_user.telegram_user_id, "no_such_user_xyz"), session, fsm)

    assert answer_mock.await_args.args[0] == t("padmin.no_search_results", "fa")


# --- delete (anonymize + suspend) ---

@pytest.mark.asyncio
async def test_user_detail_shows_a_delete_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9705)
    target = await _make_regular_user(session, telegram_user_id=9706, username="target_user")

    await padmin_users.on_user_detail(_callback(admin_user.telegram_user_id, f"padmin:user:{target.id}"), session, _fsm(admin_user.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:user_delete:{target.id}" in datas


@pytest.mark.asyncio
async def test_delete_requires_a_confirmation_step_before_anything_changes(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9707)
    target = await _make_regular_user(session, telegram_user_id=9708, username="soon_to_be_deleted")

    await padmin_users.on_user_delete_prompt(_callback(admin_user.telegram_user_id, f"padmin:user_delete:{target.id}"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert "soon_to_be_deleted" in text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:user_delete_confirm:{target.id}" in datas

    refreshed = (await session.execute(select(User).where(User.id == target.id))).scalar_one()
    assert refreshed.username == "soon_to_be_deleted"  # untouched until confirmed
    assert refreshed.status == UserStatus.ACTIVE


@pytest.mark.asyncio
async def test_confirming_delete_anonymizes_and_suspends_without_dropping_the_row(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9709)
    target = await _make_regular_user(session, telegram_user_id=9710, username="delete_me", full_name="Delete Me")

    await padmin_users.on_user_delete_confirmed(_callback(admin_user.telegram_user_id, f"padmin:user_delete_confirm:{target.id}"), session, _fsm(admin_user.telegram_user_id))

    assert answer_mock.await_args.args[0] == t("padmin.user_deleted", "fa")

    refreshed = (await session.execute(select(User).where(User.id == target.id))).scalar_one()
    assert refreshed.username is None
    assert refreshed.full_name is None
    assert refreshed.status == UserStatus.SUSPENDED
    assert refreshed.telegram_user_id == 9710  # row/FKs stay intact


# --- workspace detail: real channel identifiers, not a bare count ---

@pytest.mark.asyncio
async def test_workspace_detail_lists_channel_name_and_chat_id_not_just_a_count(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9711)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9712, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await workspace_service.create_channel(session, ctx, name="اخبار فوری", chat_id="@ourbreakingnews")

    await padmin_users.on_view_workspace(_callback(admin_user.telegram_user_id, f"padmin:view_ws:{workspace.id}"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert "اخبار فوری" in text
    assert "@ourbreakingnews" in text


@pytest.mark.asyncio
async def test_workspace_detail_shows_placeholder_when_no_channels(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9713)
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9714, name="WS")

    await padmin_users.on_view_workspace(_callback(admin_user.telegram_user_id, f"padmin:view_ws:{workspace.id}"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert t("padmin.workspace_no_channels", "fa") in text
