""""🎬 محتوای اینستاگرامی" service layer: per-channel default/custom
background settings, the platform-admin-wide override layer on top of
them, and the resolution order between the two (see
`instagram_content_service.resolve_background_bytes`'s own docstring for
the exact priority). No bot/aiogram involved — pure service + DB tests.
"""

import datetime
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select

from dastyar.content import story_render
from dastyar.core.tenant import resolve_tenant_context
from dastyar.integrations.telegram_api import TelegramAPIError
from dastyar.models.content import GeneratedContentFile
from dastyar.services import instagram_content_service as ics
from dastyar.services import workspace_service
from tests.conftest import make_workspace_with_owner


async def _make_channel(session, *, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="Ch", chat_id="-100123")
    return channel, ctx


@pytest.mark.asyncio
async def test_fresh_channel_status_is_default_for_every_kind(session):
    channel, _ = await _make_channel(session, telegram_user_id=8801)
    for kind in ics.KINDS:
        assert ics.channel_kind_status(channel, kind) == "default"


@pytest.mark.asyncio
async def test_removing_the_default_flips_status_to_removed(session):
    channel, _ = await _make_channel(session, telegram_user_id=8802)
    await ics.set_default_removed(session, channel, "story_single", True)
    assert ics.channel_kind_status(channel, "story_single") == "removed"
    # Other kinds on the same channel are untouched.
    assert ics.channel_kind_status(channel, "story_digest") == "default"


@pytest.mark.asyncio
async def test_setting_a_custom_background_flips_status_to_custom_even_if_default_was_removed(session):
    channel, _ = await _make_channel(session, telegram_user_id=8803)
    await ics.set_default_removed(session, channel, "video_cover", True)
    await ics.set_custom_background(session, channel, "video_cover", "file123")
    assert ics.channel_kind_status(channel, "video_cover") == "custom"


@pytest.mark.asyncio
async def test_clearing_custom_background_falls_back_to_removed_state(session):
    channel, _ = await _make_channel(session, telegram_user_id=8804)
    await ics.set_custom_background(session, channel, "post_single", "file123")
    await ics.set_default_removed(session, channel, "post_single", True)
    await ics.set_custom_background(session, channel, "post_single", None)
    assert ics.channel_kind_status(channel, "post_single") == "removed"


@pytest.mark.asyncio
async def test_resolve_background_bytes_uses_shipped_default_when_untouched(session):
    channel, _ = await _make_channel(session, telegram_user_id=8805)
    data = await ics.resolve_background_bytes(session, channel, "story_single")
    assert data == story_render.load_default_background("story_single")


@pytest.mark.asyncio
async def test_resolve_background_bytes_returns_none_when_channel_removed_its_default(session):
    channel, _ = await _make_channel(session, telegram_user_id=8806)
    await ics.set_default_removed(session, channel, "post_multi", True)
    assert await ics.resolve_background_bytes(session, channel, "post_multi") is None


@pytest.mark.asyncio
async def test_resolve_background_bytes_prefers_channel_custom_over_everything(session, monkeypatch):
    channel, _ = await _make_channel(session, telegram_user_id=8807)
    await ics.set_custom_background(session, channel, "story_digest", "channel-file-id")
    monkeypatch.setattr(ics, "download_file_bytes", AsyncMock(return_value=b"CHANNEL-BYTES"))

    result = await ics.resolve_background_bytes(session, channel, "story_digest")
    assert result == b"CHANNEL-BYTES"


@pytest.mark.asyncio
async def test_resolve_background_bytes_falls_back_to_shipped_default_on_download_failure(session, monkeypatch):
    channel, _ = await _make_channel(session, telegram_user_id=8808)
    await ics.set_custom_background(session, channel, "video_cover", "stale-file-id")
    monkeypatch.setattr(ics, "download_file_bytes", AsyncMock(side_effect=TelegramAPIError("gone")))

    result = await ics.resolve_background_bytes(session, channel, "video_cover")
    assert result == story_render.load_default_background("video_cover")


@pytest.mark.asyncio
async def test_platform_admin_removing_a_default_hides_it_for_every_untouched_channel(session):
    channel, _ = await _make_channel(session, telegram_user_id=8809)
    await ics.set_platform_default_removed(session, "post_single", True)
    assert await ics.resolve_background_bytes(session, channel, "post_single") is None


@pytest.mark.asyncio
async def test_platform_admin_custom_replacement_wins_over_the_shipped_default(session, monkeypatch):
    channel, _ = await _make_channel(session, telegram_user_id=8810)
    await ics.set_platform_default_custom(session, "story_single", "platform-file-id")
    monkeypatch.setattr(ics, "download_file_bytes", AsyncMock(return_value=b"PLATFORM-BYTES"))

    result = await ics.resolve_background_bytes(session, channel, "story_single")
    assert result == b"PLATFORM-BYTES"


@pytest.mark.asyncio
async def test_channel_custom_still_wins_over_a_platform_admin_replacement(session, monkeypatch):
    channel, _ = await _make_channel(session, telegram_user_id=8811)
    await ics.set_platform_default_custom(session, "story_single", "platform-file-id")
    await ics.set_custom_background(session, channel, "story_single", "channel-file-id")

    async def _fake_download(file_id):
        return f"BYTES-FOR-{file_id}".encode()

    monkeypatch.setattr(ics, "download_file_bytes", _fake_download)
    result = await ics.resolve_background_bytes(session, channel, "story_single")
    assert result == b"BYTES-FOR-channel-file-id"


# --- 24h preview cleanup ---

@pytest.mark.asyncio
async def test_cleanup_deletes_only_previews_older_than_the_window(session, monkeypatch):
    channel, ctx = await _make_channel(session, telegram_user_id=8812)
    delete_mock = AsyncMock()
    monkeypatch.setattr(ics, "delete_message", delete_mock)

    fresh = await ics.save_generation(session, existing=None, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="story_single", title="a", body=None, items=None, chat_id=111, message_ids=[1, 2], file_ids=["f1", "f2"])
    stale = await ics.save_generation(session, existing=None, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="story_single", title="b", body=None, items=None, chat_id=222, message_ids=[9], file_ids=["f9"])
    stale.created_at = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=25)
    await session.flush()

    deleted_count = await ics.cleanup_expired_previews(session)

    assert deleted_count == 1
    delete_mock.assert_awaited_once_with("222", 9)
    remaining_ids = {row.id for row in (await session.execute(select(GeneratedContentFile))).scalars().all()}
    assert fresh.id in remaining_ids
    assert stale.id not in remaining_ids


# --- "🕘 تولیدات اخیر": drafts, editing in place, and sent status ---

@pytest.mark.asyncio
async def test_save_generation_creates_a_draft_by_default(session):
    channel, ctx = await _make_channel(session, telegram_user_id=8813)
    row = await ics.save_generation(session, existing=None, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="post_single", title="t", body="b", items=None, chat_id=1, message_ids=[10], file_ids=["f1"])
    assert row.status == "draft"


@pytest.mark.asyncio
async def test_save_generation_with_existing_updates_in_place_not_a_new_row(session):
    channel, ctx = await _make_channel(session, telegram_user_id=8814)
    original = await ics.save_generation(session, existing=None, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="post_single", title="first", body=None, items=None, chat_id=1, message_ids=[10], file_ids=["f1"])
    original_created_at = original.created_at

    edited = await ics.save_generation(session, existing=original, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="post_single", title="second", body="new body", items=None, chat_id=2, message_ids=[20], file_ids=["f2"])

    assert edited.id == original.id
    assert edited.created_at == original_created_at  # editing never resets the 24h window
    assert edited.title == "second"
    assert edited.body == "new body"

    rows = (await session.execute(select(GeneratedContentFile))).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_mark_sent_removes_it_from_active_drafts(session):
    channel, ctx = await _make_channel(session, telegram_user_id=8815)
    row = await ics.save_generation(session, existing=None, workspace_id=ctx.workspace_id, channel_id=channel.id, kind="video_cover", title="t", body=None, items=None, chat_id=1, message_ids=[10], file_ids=["f1"])
    assert row in await ics.list_active_drafts(session, channel.id)

    await ics.mark_sent(session, row)

    assert row not in await ics.list_active_drafts(session, channel.id)
    assert await ics.get_draft(session, row.id) is None  # get_draft only returns active drafts


@pytest.mark.asyncio
async def test_list_active_drafts_is_scoped_to_the_channel_and_newest_first(session):
    channel_a, ctx_a = await _make_channel(session, telegram_user_id=8816)
    channel_b, _ = await _make_channel(session, telegram_user_id=8817)

    first = await ics.save_generation(session, existing=None, workspace_id=ctx_a.workspace_id, channel_id=channel_a.id, kind="video_cover", title="first", body=None, items=None, chat_id=1, message_ids=[1], file_ids=["f1"])
    second = await ics.save_generation(session, existing=None, workspace_id=ctx_a.workspace_id, channel_id=channel_a.id, kind="video_cover", title="second", body=None, items=None, chat_id=1, message_ids=[2], file_ids=["f2"])
    await ics.save_generation(session, existing=None, workspace_id=ctx_a.workspace_id, channel_id=channel_b.id, kind="video_cover", title="other channel", body=None, items=None, chat_id=1, message_ids=[3], file_ids=["f3"])

    drafts = await ics.list_active_drafts(session, channel_a.id)
    assert [d.id for d in drafts] == [second.id, first.id]
