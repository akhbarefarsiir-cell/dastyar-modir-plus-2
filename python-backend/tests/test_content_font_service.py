""""پنل مدیریت → تنظیمات پیش‌فرض کاربران → 🔤 فونت‌های پیش‌فرض محتوای
اینستاگرامی": a Platform Admin's per-weight (bold/medium/regular) font
replacement, backed by the plain GlobalSetting store — same
get/set/resolve shape as watermark_service's and
instagram_content_service's own platform-default layers.
"""

from unittest.mock import AsyncMock

import pytest

from dastyar.core.tenant import resolve_tenant_context
from dastyar.integrations.telegram_api import TelegramAPIError
from dastyar.services import content_font_service as cfs
from dastyar.services import workspace_service
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_status_is_unset_for_every_weight_by_default(session):
    status = await cfs.get_font_status(session)
    assert status == {"bold": None, "medium": None, "regular": None}


@pytest.mark.asyncio
async def test_set_custom_font_is_reflected_only_for_that_weight(session):
    await cfs.set_custom_font(session, "bold", "file-123")
    status = await cfs.get_font_status(session)
    assert status["bold"] == "file-123"
    assert status["medium"] is None
    assert status["regular"] is None


@pytest.mark.asyncio
async def test_set_custom_font_none_clears_a_previously_set_weight(session):
    await cfs.set_custom_font(session, "medium", "file-456")
    await cfs.set_custom_font(session, "medium", None)
    status = await cfs.get_font_status(session)
    assert status["medium"] is None


@pytest.mark.asyncio
async def test_resolve_font_bytes_downloads_only_configured_weights(session, monkeypatch):
    await cfs.set_custom_font(session, "bold", "file-bold")
    download_mock = AsyncMock(return_value=b"BOLD-BYTES")
    monkeypatch.setattr(cfs, "download_file_bytes", download_mock)

    result = await cfs.resolve_font_bytes(session)

    assert result == {"bold": b"BOLD-BYTES"}
    download_mock.assert_awaited_once_with("file-bold")


@pytest.mark.asyncio
async def test_resolve_font_bytes_is_empty_when_nothing_configured(session):
    assert await cfs.resolve_font_bytes(session) == {}


@pytest.mark.asyncio
async def test_resolve_font_bytes_skips_a_weight_whose_download_fails(session, monkeypatch):
    await cfs.set_custom_font(session, "bold", "file-bold")
    await cfs.set_custom_font(session, "regular", "file-regular")

    async def _fake_download(file_id):
        if file_id == "file-bold":
            raise TelegramAPIError("gone")
        return b"REGULAR-BYTES"

    monkeypatch.setattr(cfs, "download_file_bytes", _fake_download)

    result = await cfs.resolve_font_bytes(session)
    assert result == {"regular": b"REGULAR-BYTES"}


# --- per-channel font override (🎴 تولید محتوای تصویری) ---

async def _make_channel(session, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    return await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")


@pytest.mark.asyncio
async def test_channel_font_status_is_unset_by_default(session):
    channel = await _make_channel(session, 8501)
    assert cfs.channel_font_status(channel) == {"bold": None, "medium": None, "regular": None}


@pytest.mark.asyncio
async def test_set_channel_custom_font_is_reflected_only_for_that_weight_and_channel(session):
    channel = await _make_channel(session, 8502)
    other_channel = await _make_channel(session, 8503)

    await cfs.set_channel_custom_font(session, channel, "bold", "channel-bold-file")

    assert cfs.channel_font_status(channel) == {"bold": "channel-bold-file", "medium": None, "regular": None}
    assert cfs.channel_font_status(other_channel) == {"bold": None, "medium": None, "regular": None}


@pytest.mark.asyncio
async def test_set_channel_custom_font_none_reverts_to_platform_default(session):
    channel = await _make_channel(session, 8504)
    await cfs.set_channel_custom_font(session, channel, "medium", "channel-medium-file")
    await cfs.set_channel_custom_font(session, channel, "medium", None)
    assert cfs.channel_font_status(channel)["medium"] is None


@pytest.mark.asyncio
async def test_resolve_font_bytes_for_channel_prefers_channel_override_over_platform(session, monkeypatch):
    channel = await _make_channel(session, 8505)
    await cfs.set_custom_font(session, "bold", "platform-bold-file")
    await cfs.set_channel_custom_font(session, channel, "bold", "channel-bold-file")

    async def _fake_download(file_id):
        return {"platform-bold-file": b"PLATFORM-BYTES", "channel-bold-file": b"CHANNEL-BYTES"}[file_id]

    monkeypatch.setattr(cfs, "download_file_bytes", _fake_download)

    result = await cfs.resolve_font_bytes_for_channel(session, channel)
    assert result["bold"] == b"CHANNEL-BYTES"


@pytest.mark.asyncio
async def test_resolve_font_bytes_for_channel_falls_back_to_platform_for_unoverridden_weights(session, monkeypatch):
    channel = await _make_channel(session, 8506)
    await cfs.set_custom_font(session, "regular", "platform-regular-file")

    monkeypatch.setattr(cfs, "download_file_bytes", AsyncMock(return_value=b"PLATFORM-REGULAR-BYTES"))

    result = await cfs.resolve_font_bytes_for_channel(session, channel)
    assert result == {"regular": b"PLATFORM-REGULAR-BYTES"}  # no bold/medium override anywhere -> bundled default (not in dict)


@pytest.mark.asyncio
async def test_resolve_font_bytes_for_channel_keeps_platform_value_when_channel_download_fails(session, monkeypatch):
    channel = await _make_channel(session, 8507)
    await cfs.set_custom_font(session, "bold", "platform-bold-file")
    await cfs.set_channel_custom_font(session, channel, "bold", "broken-channel-file")

    async def _fake_download(file_id):
        if file_id == "broken-channel-file":
            raise TelegramAPIError("gone")
        return b"PLATFORM-BYTES"

    monkeypatch.setattr(cfs, "download_file_bytes", _fake_download)

    result = await cfs.resolve_font_bytes_for_channel(session, channel)
    assert result["bold"] == b"PLATFORM-BYTES"
