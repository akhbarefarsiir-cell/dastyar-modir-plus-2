"""Watermark pipeline (section 36): `services/watermark_service.py` is the
missing link between the pure `content/image_processing.py` engine (ported
from Bot B's `logo_utils.py`) and the Publishing worker — this exercises
it end-to-end with real Pillow images (no mocking the actual image
processing), only stubbing the Telegram file download.
"""

import io

import pytest
from PIL import Image

import dastyar.services.watermark_service as watermark_service
from dastyar.services import workspace_settings_service
from tests.conftest import make_workspace_with_owner


def _png_bytes(size: tuple[int, int], color: tuple[int, int, int, int]) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", size, color).save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.asyncio
async def test_workspace_settings_upsert(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9101, name="WS")

    assert await workspace_settings_service.get_setting(session, workspace.id, "watermark") is None

    await workspace_settings_service.set_setting(session, workspace.id, "watermark", {"enabled": True, "position": "tl"})
    stored = await workspace_settings_service.get_setting(session, workspace.id, "watermark")
    assert stored == {"enabled": True, "position": "tl"}

    await workspace_settings_service.set_setting(session, workspace.id, "watermark", {"enabled": False, "position": "tl"})
    updated = await workspace_settings_service.get_setting(session, workspace.id, "watermark")
    assert updated == {"enabled": False, "position": "tl"}


@pytest.mark.asyncio
async def test_apply_if_configured_no_op_cases(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9102, name="WS2")

    # No setting at all.
    assert await watermark_service.apply_if_configured(session, workspace.id, "file123") is None

    # Configured but disabled.
    await workspace_settings_service.set_setting(session, workspace.id, "watermark", {"enabled": False, "logo_file_id": "logo1"})
    assert await watermark_service.apply_if_configured(session, workspace.id, "file123") is None

    # Enabled but no logo uploaded yet.
    await workspace_settings_service.set_setting(session, workspace.id, "watermark", {"enabled": True})
    assert await watermark_service.apply_if_configured(session, workspace.id, "file123") is None


@pytest.mark.asyncio
async def test_apply_if_configured_produces_watermarked_bytes(session, monkeypatch):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9103, name="WS3")
    await workspace_settings_service.set_setting(
        session, workspace.id, "watermark", {"enabled": True, "logo_file_id": "logo_file", "position": "br"},
    )

    photo_bytes = _png_bytes((200, 200), (10, 20, 30, 255))
    logo_bytes = _png_bytes((40, 40), (255, 0, 0, 200))

    async def fake_download(file_id: str) -> bytes:
        return {"content_file": photo_bytes, "logo_file": logo_bytes}[file_id]

    monkeypatch.setattr(watermark_service, "download_file_bytes", fake_download)

    result = await watermark_service.apply_if_configured(session, workspace.id, "content_file")
    assert result is not None
    out = Image.open(io.BytesIO(result))
    assert out.size == (200, 200)
    # bottom-right corner should now carry the logo's red-ish pixel instead of the original solid background color.
    assert out.convert("RGB").getpixel((190, 190)) != (10, 20, 30)


# --- per-channel platform-wide default logo ---

async def _channel(session, telegram_user_id: int, name: str):
    from dastyar.core.tenant import resolve_tenant_context
    from dastyar.services import workspace_service

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name=name)
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    return ctx, channel


@pytest.mark.asyncio
async def test_apply_for_channel_uses_the_bundled_default_logo_when_unconfigured(session, monkeypatch):
    """A channel that never touched its watermark settings (the common
    case — the default applies platform-wide) still gets a watermark, using
    the bundled default logo asset rather than any Telegram file_id."""
    _ctx, channel = await _channel(session, 9104, "WS4")
    assert channel.watermark_config is None
    assert channel.watermark_default_disabled is False

    photo_bytes = _png_bytes((300, 300), (5, 5, 5, 255))

    async def fake_download(file_id: str) -> bytes:
        return photo_bytes

    monkeypatch.setattr(watermark_service, "download_file_bytes", fake_download)

    result = await watermark_service.apply_for_channel(session, channel, "content_file")
    assert result is not None
    out = Image.open(io.BytesIO(result)).convert("RGB")
    assert out.size == (300, 300)
    # some pixel in the bottom-right corner region no longer matches the
    # original solid background color — the default logo was painted there.
    corner_pixels = [out.getpixel((x, y)) for x in range(240, 300, 5) for y in range(240, 300, 5)]
    assert any(p != (5, 5, 5) for p in corner_pixels)


@pytest.mark.asyncio
async def test_apply_for_channel_default_disabled_is_a_no_op(session, monkeypatch):
    from dastyar.services import workspace_service

    ctx, channel = await _channel(session, 9105, "WS5")
    await workspace_service.set_channel_watermark_default_disabled(session, ctx, channel.id, True)

    async def fake_download(file_id: str) -> bytes:
        return _png_bytes((100, 100), (1, 2, 3, 255))

    monkeypatch.setattr(watermark_service, "download_file_bytes", fake_download)

    assert await watermark_service.apply_for_channel(session, channel, "content_file") is None


@pytest.mark.asyncio
async def test_apply_for_channel_custom_config_wins_over_the_default(session, monkeypatch):
    """A channel with its own uploaded logo never falls back to the
    bundled default, regardless of `watermark_default_disabled`."""
    from dastyar.services import workspace_service

    ctx, channel = await _channel(session, 9106, "WS6")
    photo_bytes = _png_bytes((200, 200), (9, 9, 9, 255))
    logo_bytes = _png_bytes((30, 30), (0, 255, 0, 255))

    async def fake_download(file_id: str) -> bytes:
        return {"content_file": photo_bytes, "custom_logo": logo_bytes}[file_id]

    monkeypatch.setattr(watermark_service, "download_file_bytes", fake_download)
    await workspace_service.set_channel_watermark_config(session, ctx, channel.id, {"enabled": True, "logo_file_id": "custom_logo", "position": "tl"})

    result = await watermark_service.apply_for_channel(session, channel, "content_file")
    assert result is not None
    out = Image.open(io.BytesIO(result))
    assert out.convert("RGB").getpixel((20, 20)) != (9, 9, 9)  # top-left this time, per the custom config's position
