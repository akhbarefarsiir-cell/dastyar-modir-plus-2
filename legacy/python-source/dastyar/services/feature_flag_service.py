"""Feature Flag registry (section 57) with a short-TTL in-process cache so
a Platform Admin toggle takes effect within seconds without a redeploy,
and without hitting the DB on every single check.
"""

import time

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.module import Feature

CACHE_TTL_SECONDS = 10

DEFAULT_FEATURES = {
    "telegram_rubika_enabled": (True, "اجازه فعال‌سازی ماژول Telegram → Rubika توسط Workspaceها"),
    "telegram_bale_enabled": (True, "اجازه فعال‌سازی ماژول اتصال به بله توسط Workspaceها"),
    "telegram_eitaa_enabled": (True, "اجازه فعال‌سازی ماژول اتصال به ایتا توسط Workspaceها"),
    "telegram_soroush_enabled": (True, "اجازه فعال‌سازی ماژول اتصال به سروش پلاس توسط Workspaceها"),
    "telegram_igap_enabled": (True, "اجازه فعال‌سازی ماژول اتصال به آیگپ توسط Workspaceها"),
    "transfer_bots_enabled": (True, "اجازه اتصال Workspaceها به ربات‌های انتقال مستقل (پیام‌رسان‌های داخلی، واتس‌اپ)"),
    "force_subscription_enabled": (True, "فعال بودن سیستم عضویت اجباری"),
    "card_to_card_payment_enabled": (True, "فعال بودن روش پرداخت کارت به کارت (خودکار، از طریق AbanGateway)"),
}

_cache: dict[str, tuple[float, bool]] = {}


async def ensure_defaults(session: AsyncSession) -> None:
    existing = {f.key for f in (await session.execute(select(Feature))).scalars().all()}
    for key, (enabled, description) in DEFAULT_FEATURES.items():
        if key not in existing:
            session.add(Feature(key=key, enabled=enabled, description=description))
    await session.flush()


async def is_feature_enabled(session: AsyncSession, key: str) -> bool:
    cached = _cache.get(key)
    if cached and (time.monotonic() - cached[0]) < CACHE_TTL_SECONDS:
        return cached[1]

    feature = (await session.execute(select(Feature).where(Feature.key == key))).scalar_one_or_none()
    enabled = bool(feature.enabled) if feature else DEFAULT_FEATURES.get(key, (False, ""))[0]
    _cache[key] = (time.monotonic(), enabled)
    return enabled


async def set_feature_enabled(session: AsyncSession, key: str, enabled: bool) -> Feature:
    feature = (await session.execute(select(Feature).where(Feature.key == key))).scalar_one_or_none()
    if feature is None:
        feature = Feature(key=key, enabled=enabled)
        session.add(feature)
    else:
        feature.enabled = enabled
    await session.flush()
    _cache.pop(key, None)
    return feature
