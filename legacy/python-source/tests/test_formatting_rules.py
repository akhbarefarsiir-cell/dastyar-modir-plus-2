"""Formatting/caption-cleanup rules (section 29) — the bot UI in
`bot/handlers/formatting_rules.py` is a thin wizard over these service
functions and over `content/caption_rules.py`'s pure functions; this
covers the CRUD contract the handler relies on and end-to-end that a rule
created with the exact payload shape the wizard builds actually cleans a
caption the way the original Bot B `clean_caption.py` did.
"""

import pytest

from dastyar.content.caption_rules import apply_rules
from dastyar.core.exceptions import NotFound, PermissionDenied
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import FormattingRuleKind
from dastyar.services import template_service
from tests.conftest import make_workspace_member, make_workspace_with_owner


@pytest.mark.asyncio
async def test_formatting_rule_crud(session):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9001, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    rule = await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.CAPTION_LINE_REMOVAL, payload={"phrase": "منبع:", "match": "contains"},
    )
    assert rule.is_active is True

    fetched = await template_service.get_formatting_rule(session, ctx, rule.id)
    assert fetched.id == rule.id

    active_rules = await template_service.list_formatting_rules(session, ctx)
    assert rule.id in {r.id for r in active_rules}

    await template_service.set_formatting_rule_active(session, ctx, rule.id, False)
    assert rule.id not in {r.id for r in await template_service.list_formatting_rules(session, ctx)}
    all_rules = await template_service.list_formatting_rules(session, ctx, active_only=False)
    assert rule.id in {r.id for r in all_rules}

    await template_service.delete_formatting_rule(session, ctx, rule.id)
    with pytest.raises(NotFound):
        await template_service.get_formatting_rule(session, ctx, rule.id)


@pytest.mark.asyncio
async def test_viewer_cannot_create_formatting_rule(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9002, name="WS2")
    viewer = await make_workspace_member(session, workspace, telegram_user_id=9003, role_key="viewer")
    ctx = await resolve_tenant_context(session, viewer.telegram_user_id, workspace.id)

    with pytest.raises(PermissionDenied):
        await template_service.create_formatting_rule(session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "x"})


@pytest.mark.asyncio
async def test_full_rule_set_cleans_caption_like_bot_b(session):
    """One rule of each kind the wizard can create, applied together —
    mirrors what a real Workspace would configure to replicate Bot B's
    `clean_caption.py` behavior."""
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9004, name="WS3")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.CAPTION_LINE_REMOVAL, payload={"phrase": "منبع: سایت خبری", "match": "exact"},
    )
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "[فوری] "},
    )
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.CONTINUATION_LINK_REMOVAL, payload={"phrase": "ادامه مطلب"},
    )
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.TITLE_EMOJI_RULE, payload={"phrase": "زلزله", "emoji": "🔴", "match": "contains", "priority": 5},
    )
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.REGEX_LINE_REMOVAL, payload={"pattern": r"^@\w+$"},
    )

    rules = await template_service.list_formatting_rules(session, ctx)
    rule_dicts = [{"kind": r.kind, "payload": r.payload} for r in rules]

    raw_caption = (
        "[فوری] زلزله در تهران\n"
        "متن خبر اینجاست.\n"
        "منبع: سایت خبری\n"
        "@some_other_channel\n"
        "برای ادامه مطلب اینجا کلیک کنید"
    )
    cleaned = apply_rules(raw_caption, rule_dicts, add_signature="کانال ما")

    assert "منبع: سایت خبری" not in cleaned
    assert "@some_other_channel" not in cleaned
    assert "ادامه مطلب" not in cleaned
    assert cleaned.startswith("🔴 زلزله در تهران")
    assert "[فوری]" not in cleaned
    assert cleaned.endswith("کانال ما")
