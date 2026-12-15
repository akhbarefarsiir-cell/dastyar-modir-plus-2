"""Module registry + per-workspace enable/disable (section 23-24).

`is_module_enabled` is the single choke point the Bot UI and Publishing
Engine must call before rendering or running anything module-specific
(e.g. Telegram->Rubika) — this is what keeps an optional module out of the
Core workflow and out of the UI when the workspace hasn't turned it on
(section 24/59).
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import ModuleDisabled
from dastyar.models.module import Module, WorkspaceModule
from dastyar.services.feature_flag_service import is_feature_enabled

CORE_MODULES = ["core", "direct_content", "publishing", "subscription", "administration", "monitoring"]
OPTIONAL_MODULES = ["telegram_rubika", "telegram_bale", "telegram_eitaa", "telegram_soroush", "telegram_igap"]


async def ensure_registered(session: AsyncSession) -> None:
    existing = {m.key for m in (await session.execute(select(Module))).scalars().all()}
    for key in CORE_MODULES:
        if key not in existing:
            session.add(Module(key=key, name=key.replace("_", " ").title(), is_core=True))
    for key in OPTIONAL_MODULES:
        if key not in existing:
            session.add(Module(key=key, name=key.replace("_", " ").title(), is_core=False))
    await session.flush()


async def is_module_enabled(session: AsyncSession, workspace_id: str, module_key: str) -> bool:
    module = (await session.execute(select(Module).where(Module.key == module_key))).scalar_one_or_none()
    if module is None:
        return False
    if module.is_core:
        return True

    if not await is_feature_enabled(session, f"{module_key}_enabled"):
        return False

    wm = (
        await session.execute(
            select(WorkspaceModule).where(WorkspaceModule.workspace_id == workspace_id, WorkspaceModule.module_key == module_key)
        )
    ).scalar_one_or_none()
    return bool(wm and wm.enabled)


async def require_module_enabled(session: AsyncSession, workspace_id: str, module_key: str) -> None:
    if not await is_module_enabled(session, workspace_id, module_key):
        raise ModuleDisabled(module_key)


async def set_module_enabled(session: AsyncSession, workspace_id: str, module_key: str, enabled: bool, config: dict | None = None) -> WorkspaceModule:
    wm = (
        await session.execute(
            select(WorkspaceModule).where(WorkspaceModule.workspace_id == workspace_id, WorkspaceModule.module_key == module_key)
        )
    ).scalar_one_or_none()
    if wm is None:
        wm = WorkspaceModule(workspace_id=workspace_id, module_key=module_key, enabled=enabled, config=config or {})
        session.add(wm)
    else:
        wm.enabled = enabled
        if config is not None:
            wm.config = config
    await session.flush()
    return wm
