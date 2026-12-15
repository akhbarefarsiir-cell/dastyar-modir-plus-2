"""Template CRUD (section 35) + rendering dispatch. A Template can attach
to a Channel, Destination, Route or the whole Platform depending on where
`template_id` is referenced from — the row itself is workspace-scoped and
content-type-specific via `content_type` + free-form `config`.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.content.caption_rules import CLEANUP_SCOPE_LINE, DEFAULT_CLEANUP_RULE_KEYS, DEFAULT_GENERAL_RULES
from dastyar.core.tenant import TenantContext, assert_row_in_tenant, tenant_scoped
from dastyar.core.exceptions import NotFound
from dastyar.models.content import FormattingRule, Template
from dastyar.models.enums import ContentType
from dastyar.services import global_settings_service, workspace_settings_service

CAPTION_DEFAULTS_SETTING_KEY = "caption_cleanup_defaults"
_PLATFORM_CAPTION_DEFAULTS_KEY = "caption_defaults_platform_disabled"


async def is_caption_defaults_enabled(session: AsyncSession, workspace_id: str) -> bool:
    """"قواعد و پاکسازی کپشن" defaults are on by default (same convention
    as the platform-wide default signature/watermark) — a Workspace that
    never touched the toggle keeps getting them; the ⚙️ button on the
    rules screen lets it opt out.
    """
    config = await workspace_settings_service.get_setting(session, workspace_id, CAPTION_DEFAULTS_SETTING_KEY)
    return True if config is None else bool(config.get("enabled", True))


async def set_caption_defaults_enabled(session: AsyncSession, workspace_id: str, enabled: bool) -> None:
    await workspace_settings_service.set_setting(session, workspace_id, CAPTION_DEFAULTS_SETTING_KEY, {"enabled": enabled})


async def is_caption_defaults_platform_disabled(session: AsyncSession) -> bool:
    """پنل مدیریت → تنظیمات پیش‌فرض کاربران: a Platform Admin can turn the
    whole default caption-cleanup bundle off for every workspace at once
    (a workspace's own per-workspace toggle above still applies on top —
    both must be "on" for the defaults to actually apply).
    """
    return bool(await global_settings_service.get_setting(session, _PLATFORM_CAPTION_DEFAULTS_KEY))


async def set_caption_defaults_platform_disabled(session: AsyncSession, disabled: bool) -> None:
    await global_settings_service.set_setting(session, _PLATFORM_CAPTION_DEFAULTS_KEY, disabled)


async def get_effective_default_rules(session: AsyncSession, workspace_id: str) -> list[dict]:
    """The default rule bundle to actually apply for this workspace right
    now — empty unless BOTH the platform-wide switch and this workspace's
    own toggle are on.
    """
    if await is_caption_defaults_platform_disabled(session):
        return []
    if not await is_caption_defaults_enabled(session, workspace_id):
        return []
    return DEFAULT_GENERAL_RULES


# --- 🆔 حذف آیدی / #️⃣ حذف هشتگ / 🔗 حذف لینک و هایپرلینک داخلی و خارجی ---
# A second, independent default-rule bundle (`content/caption_rules.py`'s
# `DEFAULT_CLEANUP_RULE_KEYS`/`apply_default_cleanup_rules`) — six named,
# fixed rules a user just flips on/off, each with its own scope (whole
# line vs. just the matched text), layered platform-default →
# per-channel-override the same way as `watermark_service`/
# `instagram_content_service`/`content_font_service`'s own platform-vs-
# channel layers. Deliberately NOT gated by `is_caption_defaults_platform_
# disabled` above — that switch is specific to the OLD `DEFAULT_GENERAL_
# RULES` bundle; this is a separate, additive system with its own
# controls. Every rule defaults to ON both platform-wide and per-channel
# (per explicit request), same "on unless someone turns it off"
# convention as the OLD bundle's own `is_caption_defaults_enabled`.
_PLATFORM_CLEANUP_RULES_KEY = "caption_cleanup_rules_platform_defaults"


def _default_cleanup_rule() -> dict:
    return {"enabled": True, "scope": CLEANUP_SCOPE_LINE}


async def get_platform_cleanup_rules_config(session: AsyncSession) -> dict:
    """Always returns all `DEFAULT_CLEANUP_RULE_KEYS`, each with an
    `enabled`/`scope` pair — a key never explicitly configured comes back
    as the ON-by-default shape above, so callers never need a second
    "is this key even present" check.
    """
    stored = await global_settings_service.get_setting(session, _PLATFORM_CLEANUP_RULES_KEY)
    config = {key: _default_cleanup_rule() for key in DEFAULT_CLEANUP_RULE_KEYS}
    if isinstance(stored, dict):
        for key, value in stored.items():
            if key in config and isinstance(value, dict):
                config[key] = {**config[key], **value}
    return config


async def set_platform_cleanup_rule(session: AsyncSession, key: str, *, enabled: bool | None = None, scope: str | None = None) -> None:
    if key not in DEFAULT_CLEANUP_RULE_KEYS:
        raise ValueError(f"unknown cleanup rule key: {key!r}")
    config = await get_platform_cleanup_rules_config(session)
    rule = dict(config[key])
    if enabled is not None:
        rule["enabled"] = enabled
    if scope is not None:
        rule["scope"] = scope
    config[key] = rule
    await global_settings_service.set_setting(session, _PLATFORM_CLEANUP_RULES_KEY, config)


def channel_cleanup_rules_status(channel) -> dict:
    """Per-channel view: each key -> this channel's own override dict, or
    `None` if it has none (inherits the platform default) — same shape
    convention as `content_font_service.channel_font_status`.
    """
    stored = channel.cleanup_rules_config or {}
    return {key: stored.get(key) for key in DEFAULT_CLEANUP_RULE_KEYS}


async def set_channel_cleanup_rule(session: AsyncSession, channel, key: str, *, enabled: bool | None = None, scope: str | None = None) -> None:
    if key not in DEFAULT_CLEANUP_RULE_KEYS:
        raise ValueError(f"unknown cleanup rule key: {key!r}")
    config = dict(channel.cleanup_rules_config or {})
    rule = dict(config.get(key) or _default_cleanup_rule())
    if enabled is not None:
        rule["enabled"] = enabled
    if scope is not None:
        rule["scope"] = scope
    config[key] = rule
    channel.cleanup_rules_config = config
    await session.flush()


async def clear_channel_cleanup_rule_override(session: AsyncSession, channel, key: str) -> None:
    config = dict(channel.cleanup_rules_config or {})
    if config.pop(key, None) is not None:
        channel.cleanup_rules_config = config
        await session.flush()


async def get_effective_cleanup_rules_config(session: AsyncSession, channel) -> dict:
    """The config to actually pass into `caption_rules.apply_default_
    cleanup_rules` for this channel right now: this channel's own
    override for a key when it has one, otherwise the platform-wide
    default for that key.
    """
    platform_config = await get_platform_cleanup_rules_config(session)
    channel_overrides = channel.cleanup_rules_config or {}
    return {key: (channel_overrides[key] if key in channel_overrides else platform_config[key]) for key in DEFAULT_CLEANUP_RULE_KEYS}


async def create_template(session: AsyncSession, ctx: TenantContext, *, name: str, content_type: ContentType, config: dict | None = None) -> Template:
    ctx.require_permission("workspace.templates")
    template = Template(workspace_id=ctx.workspace_id, name=name, content_type=content_type, config=config or {})
    session.add(template)
    await session.flush()
    return template


async def get_template(session: AsyncSession, ctx: TenantContext, template_id: str) -> Template:
    template = (await session.execute(tenant_scoped(select(Template).where(Template.id == template_id), Template, ctx))).scalar_one_or_none()
    if template is None:
        raise NotFound(f"template {template_id} not found in this workspace")
    assert_row_in_tenant(template, ctx)
    return template


async def list_templates(session: AsyncSession, ctx: TenantContext, *, active_only: bool = False) -> list[Template]:
    stmt = tenant_scoped(select(Template), Template, ctx)
    if active_only:
        stmt = stmt.where(Template.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def update_template(session: AsyncSession, ctx: TenantContext, template_id: str, **fields) -> Template:
    ctx.require_permission("workspace.templates")
    template = await get_template(session, ctx, template_id)
    for key, value in fields.items():
        if value is not None and hasattr(template, key):
            setattr(template, key, value)
    await session.flush()
    return template


async def set_template_active(session: AsyncSession, ctx: TenantContext, template_id: str, active: bool) -> Template:
    return await update_template(session, ctx, template_id, is_active=active)


async def duplicate_template(session: AsyncSession, ctx: TenantContext, template_id: str, *, new_name: str | None = None) -> Template:
    ctx.require_permission("workspace.templates")
    original = await get_template(session, ctx, template_id)
    copy = Template(
        workspace_id=ctx.workspace_id,
        name=new_name or f"{original.name} (کپی)",
        content_type=original.content_type,
        config=dict(original.config),
        is_active=original.is_active,
    )
    session.add(copy)
    await session.flush()
    return copy


async def delete_template(session: AsyncSession, ctx: TenantContext, template_id: str) -> None:
    ctx.require_permission("workspace.templates")
    template = await get_template(session, ctx, template_id)
    await session.delete(template)
    await session.flush()


async def create_formatting_rule(
    session: AsyncSession, ctx: TenantContext, *, kind, payload: dict, template_id: str | None = None, channel_id: str | None = None,
) -> FormattingRule:
    ctx.require_permission("workspace.templates")
    if template_id:
        await get_template(session, ctx, template_id)  # tenant-checked existence
    if channel_id:
        from dastyar.services import workspace_service

        await workspace_service.get_channel(session, ctx, channel_id)  # tenant-checked existence
    rule = FormattingRule(workspace_id=ctx.workspace_id, template_id=template_id, channel_id=channel_id, kind=kind, payload=payload)
    session.add(rule)
    await session.flush()
    return rule


async def list_formatting_rules(
    session: AsyncSession, ctx: TenantContext, *, template_id: str | None = None, channel_id: str | None = None, active_only: bool = True,
) -> list[FormattingRule]:
    """`channel_id=None` (the default) returns the Workspace-wide rules
    only (`FormattingRule.channel_id IS NULL`) — pass a real channel id to
    get just that Channel's own rules instead.
    """
    stmt = tenant_scoped(select(FormattingRule), FormattingRule, ctx)
    if active_only:
        stmt = stmt.where(FormattingRule.is_active.is_(True))
    if template_id:
        stmt = stmt.where(FormattingRule.template_id == template_id)
    stmt = stmt.where(FormattingRule.channel_id == channel_id) if channel_id else stmt.where(FormattingRule.channel_id.is_(None))
    return list((await session.execute(stmt)).scalars().all())


async def get_formatting_rule(session: AsyncSession, ctx: TenantContext, rule_id: str) -> FormattingRule:
    rule = (await session.execute(tenant_scoped(select(FormattingRule).where(FormattingRule.id == rule_id), FormattingRule, ctx))).scalar_one_or_none()
    if rule is None:
        raise NotFound(f"formatting rule {rule_id} not found in this workspace")
    assert_row_in_tenant(rule, ctx)
    return rule


async def set_formatting_rule_active(session: AsyncSession, ctx: TenantContext, rule_id: str, active: bool) -> FormattingRule:
    ctx.require_permission("workspace.templates")
    rule = await get_formatting_rule(session, ctx, rule_id)
    rule.is_active = active
    await session.flush()
    return rule


async def delete_formatting_rule(session: AsyncSession, ctx: TenantContext, rule_id: str) -> None:
    ctx.require_permission("workspace.templates")
    rule = await get_formatting_rule(session, ctx, rule_id)
    await session.delete(rule)
    await session.flush()
