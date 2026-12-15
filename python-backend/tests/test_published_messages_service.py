"""Service layer for "📊 گزارش‌ها → آخرین پیام‌های منتشرشده": record/list/
edit/delete of messages the Publishing worker actually sent to a channel
(`PublishedMessage`) — tenant-scoped like every other workspace service.
Also "🔎 گزارش پیشرفته"'s time-range + per-admin filters on `list_recent`,
and `list_senders` (the admin picker's data source).
"""

import datetime
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import resolve_tenant_context
from dastyar.integrations.telegram_api import TelegramAPIError
from dastyar.models.content import PublishedMessage
from dastyar.models.enums import ContentType
from dastyar.models.platform import Workspace
from dastyar.services import published_messages_service as pms
from dastyar.services import workspace_service
from tests.conftest import make_workspace_member, make_workspace_with_owner


async def _make_channel(session, *, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="Ch", chat_id="-100123")
    return channel, ctx


@pytest.mark.asyncio
async def test_record_published_message_creates_a_row(session):
    channel, ctx = await _make_channel(session, telegram_user_id=9001)
    row = await pms.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=42, caption="hello",
    )
    assert row.message_id == 42
    assert row.caption == "hello"
    assert row.content_type == ContentType.TEXT


@pytest.mark.asyncio
async def test_list_recent_is_scoped_to_the_workspace_and_newest_first(session):
    channel_a, ctx_a = await _make_channel(session, telegram_user_id=9002)
    channel_b, ctx_b = await _make_channel(session, telegram_user_id=9003)

    first = await pms.record_published_message(session, workspace_id=ctx_a.workspace_id, channel_id=channel_a.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel_a.chat_id, message_id=1, caption="a")
    second = await pms.record_published_message(session, workspace_id=ctx_a.workspace_id, channel_id=channel_a.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel_a.chat_id, message_id=2, caption="b")
    await pms.record_published_message(session, workspace_id=ctx_b.workspace_id, channel_id=channel_b.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel_b.chat_id, message_id=3, caption="other workspace")

    rows = await pms.list_recent(session, ctx_a)
    assert [r.id for r in rows] == [second.id, first.id]


@pytest.mark.asyncio
async def test_get_message_raises_not_found_for_another_workspaces_row(session):
    channel_a, ctx_a = await _make_channel(session, telegram_user_id=9004)
    channel_b, ctx_b = await _make_channel(session, telegram_user_id=9005)
    row = await pms.record_published_message(session, workspace_id=ctx_b.workspace_id, channel_id=channel_b.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel_b.chat_id, message_id=1, caption="x")

    with pytest.raises(NotFound):
        await pms.get_message(session, ctx_a, row.id)


@pytest.mark.asyncio
async def test_edit_message_of_text_type_calls_edit_message_text_and_updates_caption_field(session, monkeypatch):
    channel, ctx = await _make_channel(session, telegram_user_id=9006)
    row = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=5, caption="old")

    edit_text_mock = AsyncMock()
    edit_caption_mock = AsyncMock()
    monkeypatch.setattr(pms, "edit_message_text", edit_text_mock)
    monkeypatch.setattr(pms, "edit_message_caption", edit_caption_mock)

    await pms.edit_message(session, row, "new text")

    edit_text_mock.assert_awaited_once_with(channel.chat_id, 5, "new text")
    edit_caption_mock.assert_not_awaited()
    assert row.caption == "new text"


@pytest.mark.asyncio
async def test_edit_message_of_photo_type_calls_edit_message_caption(session, monkeypatch):
    channel, ctx = await _make_channel(session, telegram_user_id=9007)
    row = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.PHOTO, chat_id=channel.chat_id, message_id=6, caption="old caption")

    edit_text_mock = AsyncMock()
    edit_caption_mock = AsyncMock()
    monkeypatch.setattr(pms, "edit_message_text", edit_text_mock)
    monkeypatch.setattr(pms, "edit_message_caption", edit_caption_mock)

    await pms.edit_message(session, row, "new caption")

    edit_caption_mock.assert_awaited_once_with(channel.chat_id, 6, "new caption")
    edit_text_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_edit_message_propagates_telegram_api_error_without_updating_caption(session, monkeypatch):
    channel, ctx = await _make_channel(session, telegram_user_id=9008)
    row = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=7, caption="old")

    monkeypatch.setattr(pms, "edit_message_text", AsyncMock(side_effect=TelegramAPIError("gone")))

    with pytest.raises(TelegramAPIError):
        await pms.edit_message(session, row, "new text")
    assert row.caption == "old"  # not mutated on failure


@pytest.mark.asyncio
async def test_delete_published_message_removes_the_row_and_returns_true_on_success(session, monkeypatch):
    channel, ctx = await _make_channel(session, telegram_user_id=9009)
    row = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=8, caption="x")

    delete_mock = AsyncMock()
    monkeypatch.setattr(pms, "delete_channel_message", delete_mock)

    ok = await pms.delete_published_message(session, row)

    assert ok is True
    delete_mock.assert_awaited_once_with(channel.chat_id, 8)
    remaining = (await session.execute(select(PublishedMessage))).scalars().all()
    assert remaining == []


@pytest.mark.asyncio
async def test_delete_published_message_still_removes_the_row_when_telegram_delete_fails(session, monkeypatch):
    """A post already gone from Telegram (deleted directly in the channel)
    must not keep cluttering the list forever — the row is dropped either
    way, only the returned success flag differs, so a bulk-delete caller
    can still report an accurate per-item count.
    """
    channel, ctx = await _make_channel(session, telegram_user_id=9010)
    row = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=9, caption="x")

    monkeypatch.setattr(pms, "delete_channel_message", AsyncMock(side_effect=TelegramAPIError("already gone")))

    ok = await pms.delete_published_message(session, row)

    assert ok is False
    remaining = (await session.execute(select(PublishedMessage))).scalars().all()
    assert remaining == []


# --- "🔎 گزارش پیشرفته": time-range + per-admin filters ---

@pytest.mark.asyncio
async def test_list_recent_since_and_until_filter_the_time_range(session):
    channel, ctx = await _make_channel(session, telegram_user_id=9011)
    now = datetime.datetime.now(datetime.timezone.utc)

    old = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="old")
    old.created_at = now - datetime.timedelta(days=10)
    recent = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=2, caption="recent")
    recent.created_at = now - datetime.timedelta(hours=1)
    await session.flush()

    rows = await pms.list_recent(session, ctx, since=now - datetime.timedelta(days=1))
    assert [r.id for r in rows] == [recent.id]

    rows_until = await pms.list_recent(session, ctx, until=now - datetime.timedelta(days=5))
    assert [r.id for r in rows_until] == [old.id]


@pytest.mark.asyncio
async def test_list_recent_sender_user_id_filters_to_that_admin_only(session):
    channel, ctx = await _make_channel(session, telegram_user_id=9012)
    workspace = await session.get(Workspace, ctx.workspace_id)
    other_admin = await make_workspace_member(session, workspace, telegram_user_id=9013, role_key="admin")

    mine = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=ctx.user_id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="mine")
    await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=other_admin.id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=2, caption="theirs")

    rows = await pms.list_recent(session, ctx, sender_user_id=ctx.user_id)
    assert [r.id for r in rows] == [mine.id]


@pytest.mark.asyncio
async def test_list_recent_combines_time_range_and_sender_filters(session):
    channel, ctx = await _make_channel(session, telegram_user_id=9014)
    now = datetime.datetime.now(datetime.timezone.utc)

    match = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=ctx.user_id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="recent+mine")
    wrong_time = await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=ctx.user_id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=2, caption="old+mine")
    wrong_time.created_at = now - datetime.timedelta(days=10)
    await session.flush()

    rows = await pms.list_recent(session, ctx, since=now - datetime.timedelta(days=1), sender_user_id=ctx.user_id)
    assert [r.id for r in rows] == [match.id]


@pytest.mark.asyncio
async def test_list_senders_returns_only_distinct_users_who_actually_sent_something(session):
    channel, ctx = await _make_channel(session, telegram_user_id=9015)
    await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=ctx.user_id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="a")
    await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=ctx.user_id, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=2, caption="b")
    await pms.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=3, caption="c")

    senders = await pms.list_senders(session, ctx)
    assert [u.id for u in senders] == [ctx.user_id]


@pytest.mark.asyncio
async def test_list_senders_is_scoped_to_the_workspace(session):
    channel_a, ctx_a = await _make_channel(session, telegram_user_id=9016)
    channel_b, ctx_b = await _make_channel(session, telegram_user_id=9017)
    await pms.record_published_message(session, workspace_id=ctx_b.workspace_id, channel_id=channel_b.id, job_id=None, sender_user_id=ctx_b.user_id, content_type=ContentType.TEXT, chat_id=channel_b.chat_id, message_id=1, caption="other workspace")

    senders = await pms.list_senders(session, ctx_a)
    assert senders == []
