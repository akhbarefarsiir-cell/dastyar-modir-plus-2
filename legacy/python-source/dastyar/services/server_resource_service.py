"""Server-level resource usage (section 55, "میزان استفاده از فضای سرور") —
deliberately stdlib-only (no `psutil` dependency): the bot process runs
directly on the production host, so `shutil.disk_usage`/`/proc/meminfo`/
`os.getloadavg` already read real host-level numbers without needing a
system-monitoring library. Every function is best-effort and never raises —
a platform an OS-level call doesn't support (non-Linux, no `pg_database_
size` on SQLite, ...) just reports what it can't check instead of taking
the whole report down.
"""

import os
import shutil

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


def get_disk_usage(path: str = "/") -> dict:
    try:
        total, used, free = shutil.disk_usage(path)
        gb = 1024**3
        return {
            "total_gb": round(total / gb, 1), "used_gb": round(used / gb, 1), "free_gb": round(free / gb, 1),
            "percent_used": round(used / total * 100, 1) if total else 0.0,
        }
    except OSError as exc:
        return {"error": str(exc)}


def get_memory_usage() -> dict:
    """Linux-only (`/proc/meminfo`) — matches the production deployment
    target (docs/DEPLOYMENT.md); reports an error dict anywhere else
    instead of guessing.
    """
    try:
        raw: dict[str, int] = {}
        with open("/proc/meminfo") as f:
            for line in f:
                key, _, rest = line.partition(":")
                digits = rest.strip().split(" ", 1)[0]
                if digits.isdigit():
                    raw[key] = int(digits)  # kB
        total_kb = raw.get("MemTotal", 0)
        available_kb = raw.get("MemAvailable", total_kb)
        used_kb = max(total_kb - available_kb, 0)
        return {
            "total_mb": round(total_kb / 1024, 0), "used_mb": round(used_kb / 1024, 0), "available_mb": round(available_kb / 1024, 0),
            "percent_used": round(used_kb / total_kb * 100, 1) if total_kb else 0.0,
        }
    except OSError as exc:
        return {"error": str(exc)}


def get_load_average() -> dict:
    try:
        one, five, fifteen = os.getloadavg()
        return {"1min": round(one, 2), "5min": round(five, 2), "15min": round(fifteen, 2)}
    except OSError as exc:  # not available on some platforms
        return {"error": str(exc)}


async def get_database_size(session: AsyncSession) -> dict:
    """Only meaningful for Postgres (the required production database,
    docs/DEPLOYMENT.md) — `pg_database_size` doesn't exist on SQLite, which
    is fine since that's dev-only anyway.
    """
    try:
        result = await session.execute(text("SELECT pg_database_size(current_database())"))
        size_bytes = result.scalar_one()
        return {"size_mb": round(size_bytes / (1024**2), 1)}
    except Exception as exc:
        return {"error": str(exc)}


async def get_server_resource_report(session: AsyncSession) -> dict:
    return {
        "disk": get_disk_usage(),
        "memory": get_memory_usage(),
        "load_average": get_load_average(),
        "database": await get_database_size(session),
    }
