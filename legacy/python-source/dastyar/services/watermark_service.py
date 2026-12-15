"""Applies a Workspace's configured watermark/logo to outgoing PHOTO
content at publish time (section 36) — the missing link between the pure
`content/image_processing.py` engine (ported from Bot B's `logo_utils.py`)
and the Publishing worker. A Workspace with no logo uploaded, or with the
watermark toggled off, is a complete no-op: `apply_if_configured` returns
`None` and the caller sends the original `file_id` unchanged, exactly as
before this existed.

Video watermarking stays out of scope here, matching Bot B's own
behavior (`FEATURE_INVENTORY.md` row 7: "watermark ویدیو غیرفعال — فقط
کپی").
"""

import os
import tempfile

from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.content.image_processing import add_watermark
from dastyar.integrations.telegram_api import TelegramAPIError, download_file_bytes
from dastyar.services import global_settings_service, workspace_settings_service

SETTING_KEY = "watermark"
DEFAULT_POSITION = "br"

# Bundled platform-wide default logo — applied bottom-right to every
# channel's photos unless the channel configures its own watermark or
# explicitly disables the default (`Channel.watermark_default_disabled`).
DEFAULT_LOGO_PATH = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "default_watermark.png")

# پنل مدیریت → تنظیمات پیش‌فرض کاربران: lets a Platform Admin remove the
# bundled default logo entirely, or replace it with their own upload —
# same GlobalSetting-override-wins-over-static-default pattern as
# `instagram_content_service`'s platform-default layer.
_PLATFORM_REMOVED_KEY = "watermark_default_removed"
_PLATFORM_CUSTOM_KEY = "watermark_default_file_id"


async def get_platform_default_status(session: AsyncSession) -> dict:
    removed = bool(await global_settings_service.get_setting(session, _PLATFORM_REMOVED_KEY))
    custom_file_id = await global_settings_service.get_setting(session, _PLATFORM_CUSTOM_KEY)
    return {"removed": removed, "custom_file_id": custom_file_id or None}


async def set_platform_default_removed(session: AsyncSession, removed: bool) -> None:
    await global_settings_service.set_setting(session, _PLATFORM_REMOVED_KEY, removed)


async def set_platform_default_custom(session: AsyncSession, file_id: str | None) -> None:
    await global_settings_service.set_setting(session, _PLATFORM_CUSTOM_KEY, file_id)


def _composite(image_bytes: bytes, logo_path: str, position: str) -> bytes:
    with tempfile.TemporaryDirectory() as tmp_dir:
        input_path = os.path.join(tmp_dir, "input.jpg")
        output_path = os.path.join(tmp_dir, "output.jpg")
        with open(input_path, "wb") as f:
            f.write(image_bytes)
        add_watermark(input_path, output_path, logo_path, position=position)
        with open(output_path, "rb") as f:
            return f.read()


async def _apply_config(config: dict | None, file_id: str) -> bytes | None:
    if not config or not config.get("enabled") or not config.get("logo_file_id"):
        return None

    try:
        image_bytes = await download_file_bytes(file_id)
        logo_bytes = await download_file_bytes(config["logo_file_id"])
    except TelegramAPIError:
        return None

    with tempfile.TemporaryDirectory() as tmp_dir:
        logo_path = os.path.join(tmp_dir, "logo.png")
        with open(logo_path, "wb") as f:
            f.write(logo_bytes)
        return _composite(image_bytes, logo_path, config.get("position", DEFAULT_POSITION))


async def _apply_default_logo(session: AsyncSession, file_id: str) -> bytes | None:
    platform = await get_platform_default_status(session)
    if platform["removed"]:
        return None

    logo_bytes: bytes | None = None
    if platform["custom_file_id"]:
        try:
            logo_bytes = await download_file_bytes(platform["custom_file_id"])
        except TelegramAPIError:
            logo_bytes = None  # fall through to the bundled logo below

    try:
        image_bytes = await download_file_bytes(file_id)
    except TelegramAPIError:
        return None

    if logo_bytes is None:
        return _composite(image_bytes, DEFAULT_LOGO_PATH, DEFAULT_POSITION)
    with tempfile.TemporaryDirectory() as tmp_dir:
        logo_path = os.path.join(tmp_dir, "logo.png")
        with open(logo_path, "wb") as f:
            f.write(logo_bytes)
        return _composite(image_bytes, logo_path, DEFAULT_POSITION)


async def apply_if_configured(session: AsyncSession, workspace_id: str, file_id: str) -> bytes | None:
    config = await workspace_settings_service.get_setting(session, workspace_id, SETTING_KEY)
    return await _apply_config(config, file_id)


async def apply_for_channel(session: AsyncSession, channel, file_id: str) -> bytes | None:
    """This Channel's own watermark (`Channel.watermark_config`) takes
    priority. A Channel that never configured one falls back, in order, to:
    the legacy Workspace-wide setting (if one happens to be configured —
    kept for backward compatibility, though nothing in the current UI can
    set it any more), then the platform-wide default logo unless this
    Channel explicitly disabled it (`Channel.watermark_default_disabled`)
    or a Platform Admin removed/replaced it (پنل مدیریت → تنظیمات
    پیش‌فرض کاربران — `get_platform_default_status`).
    """
    if channel.watermark_config is not None:
        return await _apply_config(channel.watermark_config, file_id)
    workspace_result = await apply_if_configured(session, channel.workspace_id, file_id)
    if workspace_result is not None:
        return workspace_result
    if channel.watermark_default_disabled:
        return None
    return await _apply_default_logo(session, file_id)
