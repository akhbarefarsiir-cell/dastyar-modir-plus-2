"""Generic per-Workspace key/value settings (`WorkspaceSetting`) — a home
for small config blobs (e.g. watermark setup) that don't warrant their own
table. One row per (workspace_id, key); `set_setting` upserts.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.workspace import WorkspaceSetting


async def get_setting(session: AsyncSession, workspace_id: str, key: str) -> dict | None:
    row = (
        await session.execute(select(WorkspaceSetting).where(WorkspaceSetting.workspace_id == workspace_id, WorkspaceSetting.key == key))
    ).scalar_one_or_none()
    return row.value if row else None


async def set_setting(session: AsyncSession, workspace_id: str, key: str, value: dict) -> WorkspaceSetting:
    row = (
        await session.execute(select(WorkspaceSetting).where(WorkspaceSetting.workspace_id == workspace_id, WorkspaceSetting.key == key))
    ).scalar_one_or_none()
    if row is None:
        row = WorkspaceSetting(workspace_id=workspace_id, key=key, value=value)
        session.add(row)
    else:
        row.value = value
    await session.flush()
    return row
