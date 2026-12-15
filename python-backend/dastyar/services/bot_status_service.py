"""Bot Status control (section: "🚦 وضعیت ربات") — lets a Platform Admin
take the bot out of access for regular users (never for other admins,
who always need it to fix things) and disable individual user-facing
sections, either immediately or at a scheduled future time.

Backed by two GlobalSetting rows (no new table/migration needed):
- "maintenance_mode": {"scheduled_at": iso|None, "message": str|None} or
  absent entirely when maintenance is off.
- "disabled_sections": {section_key: {"scheduled_at": iso|None}} — a
  section present in this dict but with a future `scheduled_at` is not
  disabled *yet*; time is evaluated at check time, not by any background
  job, so nothing needs to "wake up" to flip the switch.
"""

import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.services import global_settings_service

MAINTENANCE_KEY = "maintenance_mode"
DISABLED_SECTIONS_KEY = "disabled_sections"

# Registered sections an admin can individually disable — kept to the
# major user-facing entry points (mirrors the main Reply Keyboard menu),
# not every possible callback deep inside a wizard.
TOGGLEABLE_SECTIONS: dict[str, str] = {
    "channels": "📢 مدیریت کانال‌ها",
    "subscription": "💳 خرید/تمدید اشتراک",
    "queue_reports": "📊 گزارش‌ها و صف انتشار",
}


def _parse(value) -> datetime.datetime | None:
    if not value:
        return None
    return datetime.datetime.fromisoformat(value)


def _is_due(scheduled_at_iso: str | None) -> bool:
    """No scheduled time at all means "immediate" — always due. A future
    time means not in effect yet.
    """
    scheduled_at = _parse(scheduled_at_iso)
    if scheduled_at is None:
        return True
    return datetime.datetime.now(datetime.timezone.utc) >= scheduled_at


# --- maintenance mode (whole bot, users only) ---

async def get_maintenance_state(session: AsyncSession) -> dict | None:
    raw = await global_settings_service.get_setting(session, MAINTENANCE_KEY)
    return raw if isinstance(raw, dict) and raw else None


async def is_maintenance_active(session: AsyncSession) -> bool:
    state = await get_maintenance_state(session)
    return state is not None and _is_due(state.get("scheduled_at"))


async def set_maintenance(session: AsyncSession, *, scheduled_at: datetime.datetime | None, message: str | None) -> None:
    await global_settings_service.set_setting(
        session, MAINTENANCE_KEY, {"scheduled_at": scheduled_at.isoformat() if scheduled_at else None, "message": message},
    )


async def clear_maintenance(session: AsyncSession) -> None:
    await global_settings_service.set_setting(session, MAINTENANCE_KEY, {})


# --- per-section disable ---

async def get_disabled_sections(session: AsyncSession) -> dict[str, dict]:
    raw = await global_settings_service.get_setting(session, DISABLED_SECTIONS_KEY)
    return raw if isinstance(raw, dict) else {}


async def is_section_disabled(session: AsyncSession, section_key: str) -> bool:
    sections = await get_disabled_sections(session)
    entry = sections.get(section_key)
    return entry is not None and _is_due(entry.get("scheduled_at"))


async def set_section_disabled(session: AsyncSession, section_key: str, *, scheduled_at: datetime.datetime | None) -> None:
    sections = await get_disabled_sections(session)
    sections[section_key] = {"scheduled_at": scheduled_at.isoformat() if scheduled_at else None}
    await global_settings_service.set_setting(session, DISABLED_SECTIONS_KEY, sections)


async def clear_section_disabled(session: AsyncSession, section_key: str) -> None:
    sections = await get_disabled_sections(session)
    sections.pop(section_key, None)
    await global_settings_service.set_setting(session, DISABLED_SECTIONS_KEY, sections)
