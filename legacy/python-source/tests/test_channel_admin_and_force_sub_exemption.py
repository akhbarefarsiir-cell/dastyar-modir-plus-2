"""Two behaviors requested after the bugfix round:

1. Adding a Channel must actually verify the bot is an admin there before
   accepting it — silently accepting a channel the bot can't post into
   just defers the failure to the first publish attempt.
2. Mandatory Membership (Force Subscription) is a gate for the general
   public only — a Platform Admin must never be blocked from their own
   platform by a marketing channel they haven't joined.
"""

import pytest
from sqlalchemy import select

import dastyar.integrations.telegram_api as telegram_api
from dastyar.core.rbac_seed import PLATFORM_ROLES
from dastyar.integrations.telegram_api import TelegramAPIError, bot_is_chat_admin
from dastyar.models.enums import MembershipKind, RoleScope
from dastyar.models.platform import PlatformAdmin, User
from dastyar.models.rbac import Role
from dastyar.bot.handlers import force_subscription as fsub_handler
import dastyar.services.force_subscription_service as fsub_service


class _FakeUser:
    def __init__(self, telegram_id: int) -> None:
        self.id = telegram_id
        self.username = None
        self.full_name = "Test"


class _FakeMessage:
    def __init__(self, telegram_id: int) -> None:
        self.from_user = _FakeUser(telegram_id)
        self.answered_with: list[str] = []

    async def answer(self, text, reply_markup=None, **kwargs):
        self.answered_with.append(text)


@pytest.mark.asyncio
async def test_bot_is_chat_admin_true_when_administrator(monkeypatch):
    monkeypatch.setattr(telegram_api, "get_bot_id", lambda: 999)

    async def fake_get_chat_member(chat_id, user_id):
        assert user_id == 999
        return {"status": "administrator"}

    monkeypatch.setattr(telegram_api, "get_chat_member", fake_get_chat_member)
    assert await bot_is_chat_admin("@some_channel") is True


@pytest.mark.asyncio
async def test_bot_is_chat_admin_false_when_plain_member(monkeypatch):
    monkeypatch.setattr(telegram_api, "get_bot_id", lambda: 999)

    async def fake_get_chat_member(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(telegram_api, "get_chat_member", fake_get_chat_member)
    assert await bot_is_chat_admin("@some_channel") is False


@pytest.mark.asyncio
async def test_bot_is_chat_admin_false_when_lookup_fails(monkeypatch):
    monkeypatch.setattr(telegram_api, "get_bot_id", lambda: 999)

    async def fake_get_chat_member(chat_id, user_id):
        raise TelegramAPIError("chat not found")

    monkeypatch.setattr(telegram_api, "get_chat_member", fake_get_chat_member)
    assert await bot_is_chat_admin("@nonexistent") is False


async def _make_platform_admin(session, *, telegram_user_id: int, role_key: str = "super_admin") -> User:
    user = User(telegram_user_id=telegram_user_id)
    session.add(user)
    await session.flush()
    role = (await session.execute(select(Role).where(Role.key == role_key, Role.scope == RoleScope.PLATFORM))).scalar_one()
    session.add(PlatformAdmin(user_id=user.id, role_id=role.id))
    await session.flush()
    return user


@pytest.mark.asyncio
async def test_platform_admin_is_exempt_from_force_subscription(session, monkeypatch):
    assert "super_admin" in PLATFORM_ROLES
    await fsub_service.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Marketing", chat_id="@marketing", scope="ALL_USERS",
    )
    admin_user = await _make_platform_admin(session, telegram_user_id=8801)

    event = _FakeMessage(admin_user.telegram_user_id)
    ok = await fsub_handler.enforce(session, event)

    assert ok is True
    assert event.answered_with == []  # never even asked to join anything


@pytest.mark.asyncio
async def test_regular_user_is_still_gated_by_force_subscription(session, monkeypatch):
    await fsub_service.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Marketing", chat_id="@marketing", scope="ALL_USERS",
    )

    async def fake_not_joined(chat_id, user_id):
        return {"status": "left"}

    monkeypatch.setattr(fsub_service, "get_chat_member", fake_not_joined)

    event = _FakeMessage(8802)
    ok = await fsub_handler.enforce(session, event)

    assert ok is False
    assert event.answered_with  # was shown the "please join" prompt
