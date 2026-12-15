"""Per-channel settings (redesign spec: هر کانال تنظیمات مستقل خودش را
دارد) — signature template, watermark, caption-cleanup rules, Rubika
link, and default publish queue mode, each scoped to one Channel instead
of the whole Workspace, with the usual tenant-isolation negative checks.
"""

import pytest

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, FormattingRuleKind, ScheduleMode
from dastyar.services import module_service, template_service, workspace_service
from tests.conftest import make_workspace_with_owner


async def _ctx_and_channel(session, telegram_user_id: int, name: str):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name=name)
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    return ctx, channel


# --- signature ---

@pytest.mark.asyncio
async def test_set_and_clear_channel_signature_text(session):
    ctx, channel = await _ctx_and_channel(session, 7100, "WS")
    assert channel.signature_text is None

    updated = await workspace_service.set_channel_signature_text(session, ctx, channel.id, "امضای من")
    assert updated.signature_text == "امضای من"

    changed = await workspace_service.set_channel_signature_text(session, ctx, channel.id, "امضای جدید")
    assert changed.signature_text == "امضای جدید"

    cleared = await workspace_service.set_channel_signature_text(session, ctx, channel.id, None)
    assert cleared.signature_text is None


@pytest.mark.asyncio
async def test_cannot_set_signature_text_on_another_workspaces_channel(session):
    ctx_a, _channel_a = await _ctx_and_channel(session, 7115, "A")
    _ctx_b, channel_b = await _ctx_and_channel(session, 7116, "B")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_signature_text(session, ctx_a, channel_b.id, "hijacked")


@pytest.mark.asyncio
async def test_set_and_clear_channel_signature_template(session):
    ctx, channel = await _ctx_and_channel(session, 7101, "WS")
    template = await template_service.create_template(session, ctx, name="Sig", content_type=ContentType.TEXT, config={"signature": "@ch1"})

    updated = await workspace_service.set_channel_signature_template(session, ctx, channel.id, template.id)
    assert updated.signature_template_id == template.id

    cleared = await workspace_service.set_channel_signature_template(session, ctx, channel.id, None)
    assert cleared.signature_template_id is None


@pytest.mark.asyncio
async def test_cannot_set_another_workspaces_template_as_signature(session):
    ctx_a, channel_a = await _ctx_and_channel(session, 7102, "A")
    ctx_b, _channel_b = await _ctx_and_channel(session, 7103, "B")
    template_b = await template_service.create_template(session, ctx_b, name="B's template", content_type=ContentType.TEXT)

    with pytest.raises(NotFound):
        await workspace_service.set_channel_signature_template(session, ctx_a, channel_a.id, template_b.id)


@pytest.mark.asyncio
async def test_cannot_configure_another_workspaces_channel(session):
    """Negative/tenant-isolation check (section 65): a forged channel_id
    from another workspace must never be settable through ctx_a."""
    ctx_a, _channel_a = await _ctx_and_channel(session, 7104, "A")
    _ctx_b, channel_b = await _ctx_and_channel(session, 7105, "B")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_signature_template(session, ctx_a, channel_b.id, None)
    with pytest.raises(NotFound):
        await workspace_service.set_channel_watermark_config(session, ctx_a, channel_b.id, {"enabled": True})
    with pytest.raises(NotFound):
        await workspace_service.set_channel_schedule(session, ctx_a, channel_b.id, ScheduleMode.IMMEDIATE)


# --- watermark ---

@pytest.mark.asyncio
async def test_channel_watermark_config_round_trips(session):
    ctx, channel = await _ctx_and_channel(session, 7106, "WS")
    updated = await workspace_service.set_channel_watermark_config(session, ctx, channel.id, {"enabled": True, "logo_file_id": "logo1", "position": "tl"})
    assert updated.watermark_config == {"enabled": True, "logo_file_id": "logo1", "position": "tl"}


# --- caption cleanup rules ---

@pytest.mark.asyncio
async def test_channel_scoped_rule_does_not_leak_into_workspace_wide_list(session):
    ctx, channel = await _ctx_and_channel(session, 7107, "WS")
    workspace_rule = await template_service.create_formatting_rule(session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "[فوری] "})
    channel_rule = await template_service.create_formatting_rule(session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "[EXCLUSIVE] "}, channel_id=channel.id)

    workspace_wide = await template_service.list_formatting_rules(session, ctx, active_only=False)
    assert {r.id for r in workspace_wide} == {workspace_rule.id}

    channel_scoped = await template_service.list_formatting_rules(session, ctx, channel_id=channel.id, active_only=False)
    assert {r.id for r in channel_scoped} == {channel_rule.id}


@pytest.mark.asyncio
async def test_cannot_create_a_rule_for_another_workspaces_channel(session):
    ctx_a, _channel_a = await _ctx_and_channel(session, 7108, "A")
    _ctx_b, channel_b = await _ctx_and_channel(session, 7109, "B")

    with pytest.raises(NotFound):
        await template_service.create_formatting_rule(session, ctx_a, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "x"}, channel_id=channel_b.id)


# --- Rubika link ---

@pytest.mark.asyncio
async def test_set_and_unlink_channel_rubika_destination(session):
    from dastyar.modules.telegram_rubika import service as rubika_service

    ctx, channel = await _ctx_and_channel(session, 7110, "WS")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_rubika", True)
    destination = await rubika_service.create_destination(session, ctx, name="D1", rubika_chat_id="c1", bot_token_ref="tok")

    linked = await workspace_service.set_channel_rubika_destination(session, ctx, channel.id, destination.id)
    assert linked.rubika_destination_id == destination.id

    unlinked = await workspace_service.set_channel_rubika_destination(session, ctx, channel.id, None)
    assert unlinked.rubika_destination_id is None


@pytest.mark.asyncio
async def test_cannot_link_another_workspaces_rubika_destination(session):
    from dastyar.modules.telegram_rubika import service as rubika_service

    ctx_a, channel_a = await _ctx_and_channel(session, 7111, "A")
    ctx_b, _channel_b = await _ctx_and_channel(session, 7112, "B")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx_b.workspace_id, "telegram_rubika", True)
    destination_b = await rubika_service.create_destination(session, ctx_b, name="B's destination", rubika_chat_id="c2", bot_token_ref="tok2")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_rubika_destination(session, ctx_a, channel_a.id, destination_b.id)


# --- Bale link ---

@pytest.mark.asyncio
async def test_set_and_unlink_channel_bale_destination(session):
    from dastyar.modules.telegram_bale import service as bale_service

    ctx, channel = await _ctx_and_channel(session, 7130, "WS")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_bale", True)
    destination = await bale_service.create_destination(session, ctx, name="D1", chat_id="c1", bot_token_ref="tok")

    linked = await workspace_service.set_channel_bale_destination(session, ctx, channel.id, destination.id)
    assert linked.bale_destination_id == destination.id

    unlinked = await workspace_service.set_channel_bale_destination(session, ctx, channel.id, None)
    assert unlinked.bale_destination_id is None


@pytest.mark.asyncio
async def test_cannot_link_another_workspaces_bale_destination(session):
    from dastyar.modules.telegram_bale import service as bale_service

    ctx_a, channel_a = await _ctx_and_channel(session, 7131, "A")
    ctx_b, _channel_b = await _ctx_and_channel(session, 7132, "B")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx_b.workspace_id, "telegram_bale", True)
    destination_b = await bale_service.create_destination(session, ctx_b, name="B's destination", chat_id="c2", bot_token_ref="tok2")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_bale_destination(session, ctx_a, channel_a.id, destination_b.id)


# --- Eitaa link ---

@pytest.mark.asyncio
async def test_set_and_unlink_channel_eitaa_destination(session):
    from dastyar.modules.telegram_eitaa import service as eitaa_service

    ctx, channel = await _ctx_and_channel(session, 7133, "WS")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_eitaa", True)
    destination = await eitaa_service.create_destination(session, ctx, name="D1", chat_id="c1", bot_token_ref="bot1:tok")

    linked = await workspace_service.set_channel_eitaa_destination(session, ctx, channel.id, destination.id)
    assert linked.eitaa_destination_id == destination.id

    unlinked = await workspace_service.set_channel_eitaa_destination(session, ctx, channel.id, None)
    assert unlinked.eitaa_destination_id is None


@pytest.mark.asyncio
async def test_cannot_link_another_workspaces_eitaa_destination(session):
    from dastyar.modules.telegram_eitaa import service as eitaa_service

    ctx_a, channel_a = await _ctx_and_channel(session, 7134, "A")
    ctx_b, _channel_b = await _ctx_and_channel(session, 7135, "B")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx_b.workspace_id, "telegram_eitaa", True)
    destination_b = await eitaa_service.create_destination(session, ctx_b, name="B's destination", chat_id="c2", bot_token_ref="bot2:tok")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_eitaa_destination(session, ctx_a, channel_a.id, destination_b.id)


# --- default destination flag ---

@pytest.mark.asyncio
async def test_new_channel_defaults_to_a_default_destination(session):
    ctx, channel = await _ctx_and_channel(session, 7120, "WS")
    assert channel.is_default_destination is True  # ambient publish keeps working for existing/unconfigured channels


@pytest.mark.asyncio
async def test_toggling_default_destination_off_and_back_on(session):
    ctx, channel = await _ctx_and_channel(session, 7121, "WS")
    off = await workspace_service.set_channel_default_destination(session, ctx, channel.id, False)
    assert off.is_default_destination is False
    on = await workspace_service.set_channel_default_destination(session, ctx, channel.id, True)
    assert on.is_default_destination is True


@pytest.mark.asyncio
async def test_cannot_toggle_another_workspaces_channel_default_flag(session):
    ctx_a, _channel_a = await _ctx_and_channel(session, 7122, "A")
    _ctx_b, channel_b = await _ctx_and_channel(session, 7123, "B")

    with pytest.raises(NotFound):
        await workspace_service.set_channel_default_destination(session, ctx_a, channel_b.id, False)


# --- default publish queue mode ---

@pytest.mark.asyncio
async def test_channel_schedule_mode_and_config_round_trip(session):
    ctx, channel = await _ctx_and_channel(session, 7113, "WS")
    assert channel.default_schedule_mode == ScheduleMode.IMMEDIATE  # model default

    scheduled = await workspace_service.set_channel_schedule(session, ctx, channel.id, ScheduleMode.SCHEDULED, {"delay_minutes": 9})
    assert scheduled.default_schedule_mode == ScheduleMode.SCHEDULED
    assert scheduled.default_schedule_config == {"delay_minutes": 9}

    draft = await workspace_service.set_channel_schedule(session, ctx, channel.id, ScheduleMode.MANUAL_APPROVAL, None)
    assert draft.default_schedule_mode == ScheduleMode.MANUAL_APPROVAL
    assert draft.default_schedule_config is None


@pytest.mark.asyncio
async def test_viewer_cannot_change_channel_settings(session):
    from dastyar.core.exceptions import PermissionDenied
    from tests.conftest import make_workspace_member

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7114, name="WS")
    owner_ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, owner_ctx, name="c1", chat_id="-100a")

    viewer = await make_workspace_member(session, workspace, telegram_user_id=7115, role_key="viewer")
    viewer_ctx = await resolve_tenant_context(session, viewer.telegram_user_id, workspace.id)

    with pytest.raises(PermissionDenied):
        await workspace_service.set_channel_schedule(session, viewer_ctx, channel.id, ScheduleMode.MANUAL_APPROVAL)
