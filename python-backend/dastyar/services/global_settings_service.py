"""Platform-wide GlobalSetting store (section 19): bot name, welcome text,
default messages, rate-limit defaults, retention days, etc. Every value a
Platform Admin should be able to change without a deploy lives here as
JSON, never as a Python constant.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.module import GlobalSetting

DEFAULTS: dict[str, dict] = {
    "bot_name": {"value": "دستیار مدیر"},
    "welcome_message": {"value": "به پلتفرم دستیار مدیر خوش آمدید 👋"},
    "force_subscription_message": {"value": "برای ادامه استفاده از ربات، ابتدا در موارد زیر عضو شوید:"},
    "rate_limit_defaults": {"value": {"bot_command": {"limit": 20, "window_seconds": 60}, "publishing": {"limit": 30, "window_seconds": 60}}},
    "backup_retention_days": {"value": 30},
    "abangateway_api_token": {"value": ""},
}


async def get_setting(session: AsyncSession, key: str) -> dict:
    row = (await session.execute(select(GlobalSetting).where(GlobalSetting.key == key))).scalar_one_or_none()
    if row is not None:
        return row.value
    return DEFAULTS.get(key, {}).get("value", {})


async def set_setting(session: AsyncSession, key: str, value: dict, description: str | None = None) -> GlobalSetting:
    row = (await session.execute(select(GlobalSetting).where(GlobalSetting.key == key))).scalar_one_or_none()
    if row is None:
        row = GlobalSetting(key=key, value=value, description=description)
        session.add(row)
    else:
        row.value = value
        if description is not None:
            row.description = description
    await session.flush()
    return row


async def ensure_defaults(session: AsyncSession) -> None:
    existing = {s.key for s in (await session.execute(select(GlobalSetting))).scalars().all()}
    for key, spec in DEFAULTS.items():
        if key not in existing:
            session.add(GlobalSetting(key=key, value=spec["value"]))
    await session.flush()
