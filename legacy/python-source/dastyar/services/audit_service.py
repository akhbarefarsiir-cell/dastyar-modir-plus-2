from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.audit import ErrorLog, PlatformAuditLog, WorkspaceAuditLog
from dastyar.models.enums import AuditScope


async def log_platform_action(
    session: AsyncSession,
    *,
    platform_admin_id: str,
    action: str,
    target_type: str,
    target_id: str | None = None,
    meta: dict | None = None,
) -> PlatformAuditLog:
    """Every sensitive Platform Admin action must call this (section 44).
    There is no corresponding delete/update helper — the log is append-only
    by construction.
    """
    entry = PlatformAuditLog(
        platform_admin_id=platform_admin_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        meta=meta or {},
    )
    session.add(entry)
    await session.flush()
    return entry


async def log_workspace_action(
    session: AsyncSession,
    *,
    workspace_id: str,
    actor_user_id: str,
    action: str,
    target_type: str,
    target_id: str | None = None,
    meta: dict | None = None,
) -> WorkspaceAuditLog:
    entry = WorkspaceAuditLog(
        workspace_id=workspace_id,
        actor_user_id=actor_user_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        meta=meta or {},
    )
    session.add(entry)
    await session.flush()
    return entry


async def log_error(
    session: AsyncSession,
    *,
    scope: AuditScope,
    source: str,
    message: str,
    workspace_id: str | None = None,
    traceback_summary: str | None = None,
) -> ErrorLog:
    """Never pass raw secrets/tokens into `message`/`traceback_summary`
    (section 54) — callers are responsible for redaction before logging.
    """
    entry = ErrorLog(
        workspace_id=workspace_id,
        scope=scope,
        source=source,
        message=message[:2000],
        traceback_summary=(traceback_summary or "")[:4000] or None,
    )
    session.add(entry)
    await session.flush()
    return entry
