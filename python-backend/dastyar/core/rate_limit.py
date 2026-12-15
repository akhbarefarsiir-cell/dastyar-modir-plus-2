import time

import redis.asyncio as redis

from dastyar.config import get_settings

_redis: redis.Redis | None = None


def _client() -> redis.Redis:
    global _redis
    if _redis is None:
        _redis = redis.from_url(get_settings().redis_url, decode_responses=True)
    return _redis


async def check_rate_limit(bucket: str, key: str, limit: int, window_seconds: int) -> bool:
    """Fixed-window counter in Redis. `bucket` groups the limit category
    (section 53: user/workspace/platform_admin/bot_command/publishing/
    transfer/api/authentication), `key` identifies the specific subject
    (a user id, a workspace id, ...). Returns True if the call is allowed.

    Limits themselves are NOT hard-coded here — callers read `limit`/
    `window_seconds` from `GlobalSetting`/`WorkspaceSetting` so Platform
    Admin can tune them without a deploy.
    """
    redis_key = f"ratelimit:{bucket}:{key}:{int(time.time()) // window_seconds}"
    client = _client()
    count = await client.incr(redis_key)
    if count == 1:
        await client.expire(redis_key, window_seconds)
    return count <= limit
