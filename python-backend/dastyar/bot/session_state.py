"""Bot-side conversation state (section 15's `state_store.py` replacement).
Aiogram's Redis FSM storage gives a shared, restart-safe, multi-process-safe
store instead of Bot B's in-memory/file-based `state_store.py` — this is
what a real deployment should run with.

For local/dev use where Redis isn't installed yet, `build_storage` probes
the connection with a short timeout and falls back to aiogram's built-in
`MemoryStorage` instead of hard-failing the whole bot process. Memory
storage loses state on restart and doesn't work across multiple processes,
so this fallback must never trigger silently in production —
ENVIRONMENT=production refuses to start instead of falling back; dev/
staging still get the warning-and-fallback behavior.
"""

import asyncio
import logging

import redis.asyncio as redis
from aiogram.fsm.storage.base import BaseStorage
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.fsm.storage.redis import RedisStorage

from dastyar.config import get_settings

logger = logging.getLogger(__name__)


async def build_storage() -> BaseStorage:
    settings = get_settings()
    client = redis.from_url(settings.redis_url)
    try:
        await asyncio.wait_for(client.ping(), timeout=2)
    except Exception as exc:
        if settings.is_production:
            raise RuntimeError(
                f"ENVIRONMENT=production است اما Redis در دسترس نیست (REDIS_URL={settings.redis_url}): {exc}\n"
                "بدون Redis، وضعیت مکالمه بین ری‌استارت‌ها از بین می‌رود و بین چند پردازش (Bot/Worker) به اشتراک "
                "گذاشته نمی‌شود — این برای اجرای واقعی قابل قبول نیست. مطمئن شوید سرویس Redis بالاست و REDIS_URL "
                "در .env درست تنظیم شده (سرویس redis در docker-compose.yml همین حالا آماده است)."
            ) from exc
        logger.warning("Redis unreachable (%s) — falling back to in-memory FSM storage (dev-only)", exc)
        return MemoryStorage()
    finally:
        await client.aclose()
    return RedisStorage.from_url(settings.redis_url)
