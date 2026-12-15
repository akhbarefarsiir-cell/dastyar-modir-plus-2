"""Anti-spam/anti-flood enforcement (section 53) on top of the Redis
counter in `core/rate_limit.py`. Limits are read from GlobalSetting
`rate_limit_defaults` so Platform Admin can retune them without a deploy.
Redis being unreachable fails OPEN (the call is allowed through, with a
warning logged) — this is an abuse guard, not a hard gate the way DB access
is, and a Redis outage must never take real usage down with it.
"""

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import RateLimited
from dastyar.core.rate_limit import check_rate_limit
from dastyar.services import global_settings_service

logger = logging.getLogger(__name__)


async def enforce(session: AsyncSession, bucket: str, key: str, *, notify_once: bool = False) -> None:
    """Raise `RateLimited` if `key` has exceeded `bucket`'s configured
    limit. With `notify_once=True`, a repeat hit within a window that
    already raised once carries `notify=False` on the exception — for a
    caller (the bot's flood middleware) that wants to block every excess
    call but only ever tell the user about the first one per window.
    """
    limits = await global_settings_service.get_setting(session, "rate_limit_defaults")
    rule = limits.get(bucket) if isinstance(limits, dict) else None
    if not rule:
        return

    try:
        allowed = await check_rate_limit(bucket, key, rule["limit"], rule["window_seconds"])
    except Exception:
        logger.warning("rate limit check failed (Redis unreachable?) — allowing %s:%s through", bucket, key, exc_info=True)
        return
    if allowed:
        return

    notify = True
    if notify_once:
        try:
            notify = await check_rate_limit(f"{bucket}:notify", key, 1, rule["window_seconds"])
        except Exception:
            notify = True
    raise RateLimited(bucket, notify=notify)
