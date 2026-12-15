""""پنل مدیریت → 🧩 تنظیمات پیش‌فرض کاربران → 🔤 فونت‌های پیش‌فرض محتوای
اینستاگرامی": lets a Platform Admin replace one of the three font weights
`content/story_render.py` renders every generated image with (`bold`/
`medium`/`regular`, all Vazirmatn by default) — or remove an override to
fall back to the bundled font again. Same GlobalSetting-backed
platform-default pattern as `watermark_service`'s and
`instagram_content_service`'s own platform-default layers.

Despite the "محتوای اینستاگرامی" name (matching the exact wording asked
for, and Instagram content being this renderer's highest-traffic use),
`content/story_render.py` is also what "🎬 تولید استوری" (`story.py`)
renders through — there is only one shared renderer and one shared font
set in this codebase, so a font replaced here applies to both.
"""

from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.integrations.telegram_api import TelegramAPIError, download_file_bytes
from dastyar.models.workspace import Channel
from dastyar.services import global_settings_service

FONT_WEIGHTS = ("bold", "medium", "regular")
FONT_FILE_EXTENSIONS = (".ttf", ".otf")


def _setting_key(weight: str) -> str:
    return f"content_font_default_file_id_{weight}"


async def get_font_status(session: AsyncSession) -> dict[str, str | None]:
    return {weight: (await global_settings_service.get_setting(session, _setting_key(weight))) or None for weight in FONT_WEIGHTS}


async def set_custom_font(session: AsyncSession, weight: str, file_id: str | None) -> None:
    await global_settings_service.set_setting(session, _setting_key(weight), file_id)


async def resolve_font_bytes(session: AsyncSession) -> dict[str, bytes]:
    """Only weights with a platform override AND a successful download are
    included — `story_render._font()` falls back to the bundled default
    for any weight missing from this dict, so neither "no override
    configured" nor "download failed" ever blocks a render.
    """
    status = await get_font_status(session)
    result: dict[str, bytes] = {}
    for weight, file_id in status.items():
        if not file_id:
            continue
        try:
            result[weight] = await download_file_bytes(file_id)
        except TelegramAPIError:
            continue
    return result


def channel_font_status(channel: Channel) -> dict[str, str | None]:
    config = channel.instagram_font_config or {}
    return {weight: config.get(weight) or None for weight in FONT_WEIGHTS}


async def set_channel_custom_font(session: AsyncSession, channel: Channel, weight: str, file_id: str | None) -> None:
    """`file_id=None` clears this channel's own override for `weight`,
    falling back to the platform-wide default again — same "no separate
    remove state, just replace/revert" shape as the platform-level font
    override (a font always has SOME value, unlike the watermark/
    background image layers which can be "removed" to show nothing).
    """
    config = dict(channel.instagram_font_config or {})
    if file_id is None:
        config.pop(weight, None)
    else:
        config[weight] = file_id
    channel.instagram_font_config = config
    await session.flush()


async def resolve_font_bytes_for_channel(session: AsyncSession, channel: Channel) -> dict[str, bytes]:
    """Priority per weight: this channel's own override > the
    platform-wide override (`resolve_font_bytes`) > the bundled default
    (`story_render._font`'s own fallback, for any weight missing from the
    returned dict). A stale/revoked channel file_id falls through to
    whatever `resolve_font_bytes` already resolved for that weight,
    exactly like every other download-failure fallback in this module.
    """
    result = await resolve_font_bytes(session)
    for weight, file_id in channel_font_status(channel).items():
        if not file_id:
            continue
        try:
            result[weight] = await download_file_bytes(file_id)
        except TelegramAPIError:
            continue
    return result
