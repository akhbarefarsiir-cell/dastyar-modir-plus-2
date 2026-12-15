"""Platform Admin "🔄 پیام‌رسان‌های داخلی" → Mandatory Membership: editing an
existing row's title/chat_id/invite_link, and its display order — the CRUD
screen (platform_admin/force_subscription.py) previously only supported
add/toggle/delete/test, with no way to fix a typo without deleting and
recreating the row (losing its scope/display_order along the way).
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

from dastyar.bot.handlers.platform_admin import force_subscription as padmin_fsub
from dastyar.bot.states import EditMembershipChatId, EditMembershipLink, EditMembershipOrder, EditMembershipTitle
from dastyar.i18n import t
from dastyar.models.enums import MembershipKind, MembershipVerificationStatus
from dastyar.models.force_subscription import MandatoryMembership, MembershipVerification
from dastyar.models.platform import User
from dastyar.services import force_subscription_service as fsub_service
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, *, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


@pytest.mark.asyncio
async def test_edit_title_updates_the_row(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9801)
    membership = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Old Title", chat_id="@old")
    fsm = _fsm(admin.telegram_user_id)

    await padmin_fsub.on_fsub_edit_title_start(_callback(admin.telegram_user_id, f"padmin:fsub_edit_title:{membership.id}"), session, fsm)
    assert await fsm.get_state() == EditMembershipTitle.waiting_title

    await padmin_fsub.on_fsub_edit_title_set(_message(admin.telegram_user_id, text="New Title"), session, fsm)

    refreshed = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership.id))).scalar_one()
    assert refreshed.display_title == "New Title"
    assert await fsm.get_state() is None


@pytest.mark.asyncio
async def test_edit_chat_id_updates_the_row_and_invalidates_cached_verifications(session, monkeypatch):
    """A stale VERIFIED result was checked against the OLD chat — after the
    chat_id changes, it must not keep letting a user through who was never
    actually checked against the new chat.
    """
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9802)
    membership = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Chan", chat_id="@old_chat")
    user = User(telegram_user_id=9803)
    session.add(user)
    await session.flush()
    session.add(MembershipVerification(user_id=user.id, mandatory_membership_id=membership.id, status=MembershipVerificationStatus.VERIFIED))
    await session.flush()

    async def bot_is_admin_there(chat_ref):
        return {"chat_id": chat_ref, "title": "Chan", "invite_link": None}

    monkeypatch.setattr(fsub_service, "inspect_channel", bot_is_admin_there)
    fsm = _fsm(admin.telegram_user_id)
    await padmin_fsub.on_fsub_edit_chat_id_start(_callback(admin.telegram_user_id, f"padmin:fsub_edit_chatid:{membership.id}"), session, fsm)
    assert await fsm.get_state() == EditMembershipChatId.waiting_chat_id

    await padmin_fsub.on_fsub_edit_chat_id_set(_message(admin.telegram_user_id, text="@new_chat"), session, fsm)

    refreshed = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership.id))).scalar_one()
    assert refreshed.chat_id == "@new_chat"
    remaining = (await session.execute(select(MembershipVerification).where(MembershipVerification.mandatory_membership_id == membership.id))).scalars().all()
    assert remaining == []  # cached verification against the old chat is gone


@pytest.mark.asyncio
async def test_edit_invite_link_can_set_and_clear(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9804)
    membership = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Chan", chat_id="@c", invite_link="https://t.me/old")
    fsm = _fsm(admin.telegram_user_id)

    await padmin_fsub.on_fsub_edit_link_start(_callback(admin.telegram_user_id, f"padmin:fsub_edit_link:{membership.id}"), session, fsm)
    assert await fsm.get_state() == EditMembershipLink.waiting_link
    await padmin_fsub.on_fsub_edit_link_set(_message(admin.telegram_user_id, text="https://t.me/new"), session, fsm)

    refreshed = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership.id))).scalar_one()
    assert refreshed.invite_link == "https://t.me/new"

    await padmin_fsub.on_fsub_edit_link_start(_callback(admin.telegram_user_id, f"padmin:fsub_edit_link:{membership.id}"), session, fsm)
    await padmin_fsub.on_fsub_edit_link_set(_message(admin.telegram_user_id, text="-"), session, fsm)

    refreshed = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership.id))).scalar_one()
    assert refreshed.invite_link is None


@pytest.mark.asyncio
async def test_edit_display_order_reorders_which_channel_shows_first(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9805)
    first = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="A", chat_id="@a", display_order=0)
    second = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="B", chat_id="@b", display_order=1)
    fsm = _fsm(admin.telegram_user_id)

    # Push "B" in front of "A".
    await padmin_fsub.on_fsub_edit_order_start(_callback(admin.telegram_user_id, f"padmin:fsub_edit_order:{second.id}"), session, fsm)
    assert await fsm.get_state() == EditMembershipOrder.waiting_order
    await padmin_fsub.on_fsub_edit_order_set(_message(admin.telegram_user_id, text="-1"), session, fsm)

    active = await fsub_service.get_active_memberships(session, ["ALL_USERS"])
    assert [m.id for m in active] == [second.id, first.id]


@pytest.mark.asyncio
async def test_edit_display_order_rejects_non_numeric_input(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9806)
    membership = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Chan", chat_id="@c")
    fsm = _fsm(admin.telegram_user_id)
    await fsm.update_data(edit_membership_id=membership.id)
    await fsm.set_state(EditMembershipOrder.waiting_order)

    await padmin_fsub.on_fsub_edit_order_set(_message(admin.telegram_user_id, text="not-a-number"), session, fsm)

    assert answer_mock.await_args.args[0] == t("padmin.invalid_membership_order", "fa")
    refreshed = (await session.execute(select(MandatoryMembership).where(MandatoryMembership.id == membership.id))).scalar_one()
    assert refreshed.display_order == 0  # untouched
