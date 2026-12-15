import logging
from unittest.mock import AsyncMock

import pytest

import dastyar.services.force_subscription_service as fsub
from dastyar.integrations.telegram_api import TelegramAPIError
from dastyar.models.enums import MembershipKind
from dastyar.models.platform import User


@pytest.mark.asyncio
async def test_pending_membership_blocks_until_verified(session, monkeypatch):
    membership = await fsub.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="News", chat_id="@news_channel", scope="ALL_USERS",
    )
    user = User(telegram_user_id=9001)
    session.add(user)
    await session.flush()

    async def fake_not_joined(chat_id, user_id):
        return {"status": "left"}

    monkeypatch.setattr(fsub, "get_chat_member", fake_not_joined)
    pending = await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])
    assert [p.id for p in pending] == [membership.id]

    async def fake_joined(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(fsub, "get_chat_member", fake_joined)
    # force a fresh check by invalidating the cached verification's TTL
    fsub.RECHECK_TTL_SECONDS = 0
    pending_after = await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])
    assert pending_after == []


@pytest.mark.asyncio
async def test_inactive_membership_is_not_enforced(session, monkeypatch):
    membership = await fsub.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Old", chat_id="@old", scope="ALL_USERS",
    )
    await fsub.set_membership_active(session, membership, False)

    user = User(telegram_user_id=9002)
    session.add(user)
    await session.flush()

    pending = await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])
    assert pending == []


@pytest.mark.asyncio
async def test_bad_chat_id_logs_the_real_telegram_error_instead_of_swallowing_it(session, monkeypatch, caplog):
    """A wrong chat_id format (the #1 real-world reason a membership check
    never passes for anyone) used to fail with zero trace anywhere — an
    admin had no way to tell "misconfigured" apart from "just not joined
    yet". It must at least be logged."""
    membership = await fsub.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Bad", chat_id="not_a_valid_chat_id", scope="ALL_USERS",
    )
    user = User(telegram_user_id=9003)
    session.add(user)
    await session.flush()

    async def fake_chat_not_found(chat_id, user_id):
        raise TelegramAPIError("getChatMember failed: Bad Request: chat not found")

    monkeypatch.setattr(fsub, "get_chat_member", fake_chat_not_found)
    monkeypatch.setattr(fsub, "send_message", AsyncMock())

    with caplog.at_level(logging.WARNING, logger="dastyar.services.force_subscription_service"):
        pending = await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])

    # bot-standard: a channel the bot can't check never locks users out.
    assert membership.id not in [p.id for p in pending]
    assert any("not_a_valid_chat_id" in record.message for record in caplog.records)


# --- bot-standard: broken channel, restricted members, positive-only cache ---

async def _user(session, telegram_user_id: int) -> User:
    user = User(telegram_user_id=telegram_user_id)
    session.add(user)
    await session.flush()
    return user


@pytest.mark.asyncio
async def test_broken_channel_alerts_admins_once_and_does_not_block(session, monkeypatch):
    from tests.test_platform_admin_panel import make_platform_admin

    admin = await make_platform_admin(session, telegram_user_id=9010)
    membership = await fsub.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Gone", chat_id="@gone")
    user = await _user(session, 9011)
    fsub._alerted_broken.discard(membership.id)

    async def bot_removed(chat_id, user_id):
        raise TelegramAPIError("getChatMember failed: Bad Request: member list is inaccessible")

    send = AsyncMock()
    monkeypatch.setattr(fsub, "get_chat_member", bot_removed)
    monkeypatch.setattr(fsub, "send_message", send)

    assert await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"]) == []
    assert await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"]) == []
    assert send.await_count == 1  # alerted once, not on every user update
    assert send.await_args.args[0] == admin.telegram_user_id
    assert "@gone" in send.await_args.args[1]


@pytest.mark.asyncio
async def test_failing_alert_send_does_not_raise(session, monkeypatch):
    from tests.test_platform_admin_panel import make_platform_admin

    await make_platform_admin(session, telegram_user_id=9012)
    membership = await fsub.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Gone2", chat_id="@gone2")
    user = await _user(session, 9013)
    fsub._alerted_broken.discard(membership.id)

    async def bot_removed(chat_id, user_id):
        raise TelegramAPIError("chat not found")

    monkeypatch.setattr(fsub, "get_chat_member", bot_removed)
    monkeypatch.setattr(fsub, "send_message", AsyncMock(side_effect=RuntimeError("blocked by user")))
    assert await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"]) == []


@pytest.mark.parametrize(
    "member, joined",
    [
        ({"status": "member"}, True),
        ({"status": "administrator"}, True),
        ({"status": "creator"}, True),
        ({"status": "restricted", "is_member": True}, True),
        ({"status": "restricted", "is_member": False}, False),
        ({"status": "left"}, False),
        ({"status": "kicked"}, False),
    ],
)
def test_status_from_member(member, joined):
    from dastyar.models.enums import MembershipVerificationStatus

    assert (fsub.status_from_member(member) == MembershipVerificationStatus.VERIFIED) is joined


@pytest.mark.asyncio
async def test_not_member_is_never_cached(session, monkeypatch):
    """A user who just joined passes on the very next check (no negative cache)."""
    monkeypatch.setattr(fsub, "RECHECK_TTL_SECONDS", 600)
    membership = await fsub.create_membership(session, kind=MembershipKind.CHANNEL, display_title="N", chat_id="@n")
    user = await _user(session, 9014)
    calls = []

    async def left_then_member(chat_id, user_id):
        calls.append(chat_id)
        return {"status": "left"} if len(calls) == 1 else {"status": "member"}

    monkeypatch.setattr(fsub, "get_chat_member", left_then_member)
    assert [p.id for p in await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])] == [membership.id]
    assert await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"]) == []
    # positive result is cached (≤10 min): no third API call
    assert await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"]) == []
    assert len(calls) == 2
    assert fsub.RECHECK_TTL_SECONDS <= 600


@pytest.mark.asyncio
async def test_delete_membership_with_cached_verifications(session, monkeypatch):
    from sqlalchemy import select

    from dastyar.models.force_subscription import MandatoryMembership, MembershipVerification

    membership = await fsub.create_membership(session, kind=MembershipKind.CHANNEL, display_title="D", chat_id="@d")
    user = await _user(session, 9015)

    async def member(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(fsub, "get_chat_member", member)
    await fsub.check_all(session, user.id, user.telegram_user_id, ["ALL_USERS"])
    await fsub.delete_membership(session, membership)

    assert (await session.execute(select(MandatoryMembership))).scalars().all() == []
    assert (await session.execute(select(MembershipVerification))).scalars().all() == []


@pytest.mark.parametrize(
    "text, expected",
    [
        ("@news", "@news"),
        ("news_channel", "@news_channel"),
        ("https://t.me/news_channel", "@news_channel"),
        ("t.me/news_channel/", "@news_channel"),
        ("-1001234567890", "-1001234567890"),
        ("https://t.me/+AbCdEf", "https://t.me/+AbCdEf"),
    ],
)
def test_normalize_chat_ref(text, expected):
    assert fsub.normalize_chat_ref(text) == expected


@pytest.mark.asyncio
async def test_inspect_channel_requires_bot_admin(monkeypatch):
    async def bot_is_member(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(fsub, "get_bot_id", lambda: 1)
    monkeypatch.setattr(fsub, "get_chat_member", bot_is_member)
    with pytest.raises(fsub.BotNotChannelAdmin):
        await fsub.inspect_channel("@news")


@pytest.mark.asyncio
async def test_inspect_channel_returns_numeric_id_title_and_link(monkeypatch):
    async def bot_is_admin(chat_id, user_id):
        return {"status": "administrator"}

    async def chat(chat_id):
        return {"id": -1001, "title": "News", "username": None}

    monkeypatch.setattr(fsub, "get_bot_id", lambda: 1)
    monkeypatch.setattr(fsub, "get_chat_member", bot_is_admin)
    monkeypatch.setattr(fsub, "get_chat", chat)
    monkeypatch.setattr(fsub, "export_chat_invite_link", AsyncMock(return_value="https://t.me/+secret"))

    info = await fsub.inspect_channel("-1001")
    assert info == {"chat_id": "-1001", "title": "News", "invite_link": "https://t.me/+secret"}
