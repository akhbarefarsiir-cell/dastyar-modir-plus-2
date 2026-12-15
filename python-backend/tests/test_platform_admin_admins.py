"""Regression tests for the Platform Admins section, extended per request:
add a new admin by @username (not just numeric Telegram id), show
username/name in the admin list, and restrict removing/reactivating an
admin's access to the platform's one root admin account (@Mohamadafsahi).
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

from dastyar.bot.handlers.platform_admin import admins as padmin_admins
from dastyar.bot.states import AddPlatformAdmin
from dastyar.i18n import t
from dastyar.models.platform import PlatformAdmin, User
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, *, username: str | None = None, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T", username=username), text=text)


def _callback(user_id: int, data: str, *, username: str | None = None) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T", username=username), chat_instance="x", data=data, message=_message(user_id, username=username))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


# --- add admin by username ---

@pytest.mark.asyncio
async def test_add_admin_by_username_finds_an_existing_user(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9801)
    target = User(telegram_user_id=9802, username="future_admin")
    session.add(target)
    await session.flush()

    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(AddPlatformAdmin.waiting_telegram_id)

    await padmin_admins.on_admin_telegram_id(_message(admin_user.telegram_user_id, text="@future_admin"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:admin_role:super_admin" in datas
    data = await fsm.get_data()
    assert data["target_user_id"] == target.id


@pytest.mark.asyncio
async def test_add_admin_by_username_not_found_gives_a_clear_error(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9803)
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(AddPlatformAdmin.waiting_telegram_id)

    await padmin_admins.on_admin_telegram_id(_message(admin_user.telegram_user_id, text="@nobody_here"), session, fsm)

    assert answer_mock.await_args.args[0] == t("padmin.admin_username_not_found", "fa")


@pytest.mark.asyncio
async def test_add_admin_by_numeric_id_still_works(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9804)
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(AddPlatformAdmin.waiting_telegram_id)

    await padmin_admins.on_admin_telegram_id(_message(admin_user.telegram_user_id, text="555444333"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:admin_role:super_admin" in datas
    created = (await session.execute(select(User).where(User.telegram_user_id == 555444333))).scalar_one()
    data = await fsm.get_data()
    assert data["target_user_id"] == created.id


# --- list shows username ---

@pytest.mark.asyncio
async def test_admins_list_shows_username(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9805, role_key="super_admin")
    admin_user.username = "the_admin"
    await session.flush()

    await padmin_admins.on_admins_menu(_message(admin_user.telegram_user_id), session, _fsm(admin_user.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    button_texts = [b.text for row in markup.inline_keyboard for b in row]
    assert any("@the_admin" in text for text in button_texts)


# --- remove/reactivate restricted to the root admin ---

@pytest.mark.asyncio
async def test_non_root_admin_never_sees_the_deactivate_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    caller = await make_platform_admin(session, telegram_user_id=9806)
    target = await make_platform_admin(session, telegram_user_id=9807, role_key="viewer")
    target_admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.user_id == target.id))).scalar_one()

    await padmin_admins.on_admin_detail(_callback(caller.telegram_user_id, f"padmin:admin_detail:{target_admin.id}", username="not_root"), session, _fsm(caller.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:admin_toggle:{target_admin.id}" not in datas


@pytest.mark.asyncio
async def test_non_root_admin_toggle_is_refused_even_via_stale_callback(session, monkeypatch):
    """Defense in depth: even if a stale keyboard somehow still shows the
    button, the handler itself must refuse anyone but the root admin."""
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    callback_answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer_mock)

    caller = await make_platform_admin(session, telegram_user_id=9808)
    target = await make_platform_admin(session, telegram_user_id=9809, role_key="viewer")
    target_admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.user_id == target.id))).scalar_one()

    await padmin_admins.on_admin_toggle(_callback(caller.telegram_user_id, f"padmin:admin_toggle:{target_admin.id}", username="definitely_not_root"), session, _fsm(caller.telegram_user_id))

    callback_answer_mock.assert_awaited_once()
    assert callback_answer_mock.await_args.args[0] == t("padmin.root_admin_only", "fa")
    refreshed = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == target_admin.id))).scalar_one()
    assert refreshed.is_active is True  # untouched


@pytest.mark.asyncio
async def test_root_admin_can_deactivate_and_reactivate(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    root = await make_platform_admin(session, telegram_user_id=9810)
    root.username = "Mohamadafsahi"
    target = await make_platform_admin(session, telegram_user_id=9811, role_key="viewer")
    target_admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.user_id == target.id))).scalar_one()
    await session.flush()
    fsm = _fsm(root.telegram_user_id)

    # Root sees the deactivate button on the detail screen.
    await padmin_admins.on_admin_detail(_callback(root.telegram_user_id, f"padmin:admin_detail:{target_admin.id}", username="Mohamadafsahi"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:admin_toggle:{target_admin.id}" in datas

    # Tapping it asks for confirmation, doesn't change anything yet.
    await padmin_admins.on_admin_toggle(_callback(root.telegram_user_id, f"padmin:admin_toggle:{target_admin.id}", username="Mohamadafsahi"), session, fsm)
    refreshed = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == target_admin.id))).scalar_one()
    assert refreshed.is_active is True

    # Confirming actually deactivates.
    await padmin_admins.on_admin_deactivate_confirmed(_callback(root.telegram_user_id, f"padmin:admin_deact_ok:{target_admin.id}", username="Mohamadafsahi"), session, fsm)
    refreshed = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == target_admin.id))).scalar_one()
    assert refreshed.is_active is False

    # Toggling again (now inactive) reactivates immediately, no confirmation needed.
    await padmin_admins.on_admin_toggle(_callback(root.telegram_user_id, f"padmin:admin_toggle:{target_admin.id}", username="Mohamadafsahi"), session, fsm)
    refreshed = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == target_admin.id))).scalar_one()
    assert refreshed.is_active is True
