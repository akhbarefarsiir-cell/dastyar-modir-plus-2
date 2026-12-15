"""Tell the platform admins in Telegram when the bot goes down and comes back up.

A restart (update, `docker compose restart`, `systemctl restart`, server
reboot) sends "stopped" on SIGTERM/SIGINT and "started" with a startup
report on the next start. A stop that gave no chance to say goodbye (power
cut, crash, SIGKILL) is detected on the next start by the marker file that
only a clean stop removes.

Only the bot process (`python -m dastyar.bot.main`) calls this — the API,
the arq worker and the separate backup_notifier bot never do, so each
start/stop produces exactly one notice per admin. Recipients are every
active PlatformAdmin (admins and super admins), never public users.
Nothing here may stop the bot from starting or stopping: every send has a
timeout and its own try/except, all chats are sent in parallel.
"""

from __future__ import annotations

import asyncio
import datetime
import json
import logging
from pathlib import Path

import jdatetime
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.config import get_settings
from dastyar.i18n import t
from dastyar.models.content import PublishingJob
from dastyar.models.enums import JobStatus, SubscriptionStatus
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.models.platform import PlatformAdmin, User, Workspace
from dastyar.models.subscription import Subscription
from dastyar.models.workspace import Channel
from dastyar.services import bot_status_service, feature_flag_service, monitoring_service, payment_gateway, report_backup_switch

logger = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parents[2]
MARKER_NAME = "running.marker"
SEND_TIMEOUT = 5.0
CHECK_TIMEOUT = 3.0
DEFAULT_NAME_FA = "دستیار مدیر پلاس"
LANG = "fa"
_IRAN_OFFSET = datetime.timedelta(hours=3, minutes=30)

# (translation key of the tool name, feature flag, settings attribute, env var)
MESSENGERS = [
    ("lifecycle.tool.rubika", "telegram_rubika_enabled", "rubika_bot_token", "RUBIKA_BOT_TOKEN"),
    ("lifecycle.tool.bale", "telegram_bale_enabled", "bale_bot_token", "BALE_BOT_TOKEN"),
    ("lifecycle.tool.eitaa", "telegram_eitaa_enabled", "eitaa_bot_token", "EITAA_BOT_TOKEN"),
    ("lifecycle.tool.soroush", "telegram_soroush_enabled", "soroush_bot_token", "SOROUSH_BOT_TOKEN"),
    ("lifecycle.tool.igap", "telegram_igap_enabled", "igap_bot_token", "IGAP_BOT_TOKEN"),
]


def bot_name_fa() -> str:
    """The bot's Persian name: `name_fa` of deploy/backup.json (one source of truth)."""
    try:
        name = json.loads((REPO_ROOT / "deploy" / "backup.json").read_text(encoding="utf-8")).get("name_fa")
    except (OSError, ValueError):
        name = None
    return name or DEFAULT_NAME_FA


def version() -> str:
    """Short git commit of the running code, read from .git without the git binary."""
    git = REPO_ROOT / ".git"
    try:
        head = (git / "HEAD").read_text(encoding="utf-8").strip()
        if not head.startswith("ref: "):
            return head[:7]
        ref = head[5:]
        ref_file = git / ref
        if ref_file.is_file():
            return ref_file.read_text(encoding="utf-8").strip()[:7]
        for line in (git / "packed-refs").read_text(encoding="utf-8").splitlines():
            if line.endswith(" " + ref):
                return line.split(" ", 1)[0][:7]
    except OSError:
        pass
    return "—"


def data_dir() -> Path:
    return Path(get_settings().data_dir)


def mark_running(folder: Path) -> bool:
    """Create the marker; True when it already existed (the last stop sent no notice)."""
    folder.mkdir(parents=True, exist_ok=True)
    marker = folder / MARKER_NAME
    unclean = marker.exists()
    marker.write_text("running\n", encoding="utf-8")
    return unclean


def mark_stopped(folder: Path) -> None:
    (folder / MARKER_NAME).unlink(missing_ok=True)


async def recipients(session: AsyncSession) -> list[int]:
    rows = await session.execute(
        select(User.telegram_user_id).join(PlatformAdmin, PlatformAdmin.user_id == User.id).where(PlatformAdmin.is_active.is_(True))
    )
    return sorted({row for row in rows.scalars() if row})


async def _count(session: AsyncSession, model, *where) -> int:
    return (await session.execute(select(func.count()).select_from(model).where(*where))).scalar_one()


def _ok(key: str) -> str:
    return t("lifecycle.tool_ok", LANG, name=t(key, LANG))


def _warn(key: str, why: str) -> str:
    return t("lifecycle.tool_warn", LANG, name=t(key, LANG), why=why)


async def _redis_up() -> bool:
    try:
        result = await asyncio.wait_for(monitoring_service.check_redis(), CHECK_TIMEOUT)
    except Exception:  # noqa: BLE001 — a health probe must never stop the report
        return False
    return result.get("status") == "UP"


async def tool_lines(session: AsyncSession) -> list[str]:
    settings = get_settings()
    lines = [_ok("lifecycle.tool.bot")]

    db = await monitoring_service.check_database(session)
    if db.get("status") != "UP":
        return lines + [_warn("lifecycle.tool.db", t("lifecycle.why.db_down", LANG, error=db.get("error", "")))]
    lines.append(_ok("lifecycle.tool.db"))

    lines.append(_ok("lifecycle.tool.redis") if await _redis_up() else _warn("lifecycle.tool.redis", t("lifecycle.why.redis_down", LANG)))

    for name_key, flag, attr, env in MESSENGERS:
        if not await feature_flag_service.is_feature_enabled(session, flag):
            lines.append(_warn(name_key, t("lifecycle.why.flag_off", LANG, key=flag)))
        elif not getattr(settings, attr, ""):
            lines.append(_warn(name_key, t("lifecycle.why.no_token", LANG, env=env)))
        else:
            lines.append(_ok(name_key))

    if not await feature_flag_service.is_feature_enabled(session, "transfer_bots_enabled"):
        lines.append(_warn("lifecycle.tool.transfer", t("lifecycle.why.flag_off", LANG, key="transfer_bots_enabled")))
    else:
        lines.append(_ok("lifecycle.tool.transfer"))

    if not await feature_flag_service.is_feature_enabled(session, "card_to_card_payment_enabled"):
        lines.append(_warn("lifecycle.tool.payments", t("lifecycle.why.flag_off", LANG, key="card_to_card_payment_enabled")))
    elif not await payment_gateway.is_gateway_configured(session):
        lines.append(_warn("lifecycle.tool.payments", t("lifecycle.why.gateway", LANG)))
    else:
        lines.append(_ok("lifecycle.tool.payments"))

    if await bot_status_service.is_maintenance_active(session):
        lines.append(_warn("lifecycle.tool.access", t("lifecycle.why.maintenance", LANG)))
    else:
        lines.append(_ok("lifecycle.tool.access"))

    lines.append(
        t(
            "lifecycle.counts", LANG,
            users=await _count(session, User),
            workspaces=await _count(session, Workspace),
            subscriptions=await _count(session, Subscription, Subscription.status == SubscriptionStatus.ACTIVE),
            channels=await _count(session, Channel, Channel.is_active.is_(True)),
            queued=await _count(session, PublishingJob, PublishingJob.status.in_([JobStatus.PENDING, JobStatus.RETRYING])),
        )
    )
    return lines


async def force_subscription_line(session: AsyncSession) -> str:
    if not await feature_flag_service.is_feature_enabled(session, "force_subscription_enabled"):
        return t("lifecycle.fsub_off", LANG)
    active = await _count(session, MandatoryMembership, MandatoryMembership.is_active.is_(True))
    return t("lifecycle.fsub_on", LANG, count=active) if active else t("lifecycle.fsub_empty", LANG)


def backup_line() -> str:
    from dastyar.bot.handlers.platform_admin.report_backup import format_iso

    enabled = report_backup_switch.read_switch()["enabled"]
    status = report_backup_switch.read_status()
    if not status:
        detail = t("lifecycle.backup_not_connected", LANG)
    elif status.get("ok") is False:
        detail = t("lifecycle.backup_error", LANG, error=str(status.get("error") or "—")[:200])
    elif status.get("last_sent_at"):
        detail = t("lifecycle.backup_last", LANG, when=format_iso(status["last_sent_at"]))
    else:
        detail = t("lifecycle.backup_never", LANG)
    return t("lifecycle.backup", LANG, state=t("lifecycle.backup_on" if enabled else "lifecycle.backup_off", LANG), detail=detail)


def _now_tehran(now: datetime.datetime | None) -> jdatetime.datetime:
    now = now or datetime.datetime.now(datetime.timezone.utc)
    return jdatetime.datetime.fromgregorian(datetime=now.astimezone(datetime.timezone.utc).replace(tzinfo=None) + _IRAN_OFFSET)


async def started_text(session: AsyncSession, *, unclean: bool, now: datetime.datetime | None = None) -> str:
    local = _now_tehran(now)
    lines = [t("lifecycle.started", LANG, name=bot_name_fa())]
    if unclean:
        lines.append(t("lifecycle.unclean", LANG))
    lines.append(t("lifecycle.report_header", LANG, date=local.strftime("%Y/%m/%d"), time=local.strftime("%H:%M"), version=version()))
    lines.append(t("lifecycle.tools_header", LANG))
    lines.extend(await tool_lines(session))
    lines.append(await force_subscription_line(session))
    lines.append(backup_line())
    lines.append(t("lifecycle.manage", LANG))
    return "\n".join(lines)


def stopped_text() -> str:
    return t("lifecycle.stopped", LANG, name=bot_name_fa())


async def notify(bot, chat_ids: list[int], text: str, *, timeout: float = SEND_TIMEOUT) -> int:
    """Send to every chat; a blocked or slow chat never stops the others. Returns how many got it."""

    async def one(chat_id: int) -> bool:
        try:
            await asyncio.wait_for(bot.send_message(chat_id, text, parse_mode=None), timeout)
            return True
        except Exception as exc:  # noqa: BLE001 — a notice must never stop the bot
            logger.warning("start/stop notice to %s not sent: %s", chat_id, exc)
            return False

    return sum(await asyncio.gather(*(one(chat_id) for chat_id in chat_ids)))


async def announce_start(bot, session_factory, folder: Path | None = None) -> None:
    folder = folder or data_dir()
    try:
        unclean = mark_running(folder)
    except OSError:
        logger.exception("could not write the running marker in %s", folder)
        unclean = False
    try:
        async with session_factory() as session:
            text = await started_text(session, unclean=unclean)
            chat_ids = await recipients(session)
    except Exception:  # noqa: BLE001
        logger.exception("could not build the start notice")
        return
    await notify(bot, chat_ids, text)


async def announce_stop(bot, session_factory, folder: Path | None = None) -> None:
    folder = folder or data_dir()
    try:
        async with session_factory() as session:
            chat_ids = await recipients(session)
        await notify(bot, chat_ids, stopped_text())
    except Exception:  # noqa: BLE001
        logger.exception("could not send the stop notice")
    finally:
        try:
            mark_stopped(folder)
        except OSError:
            logger.exception("could not remove the running marker in %s", folder)
