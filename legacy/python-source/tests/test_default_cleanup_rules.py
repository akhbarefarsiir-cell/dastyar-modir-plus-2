""""🧹 پاکسازی پیش‌فرض متن" — the six named, fixed default cleanup rules
(`content/caption_rules.py`'s `DEFAULT_CLEANUP_RULE_KEYS`: remove
Telegram IDs/hashtags/external+internal links/external+internal
hyperlinks), independent of the free-form `FormattingRule` CRUD and of
the OLD single-switch `DEFAULT_GENERAL_RULES` bundle covered by
`test_caption_cleanup_defaults.py`. Covers the pure regex engine, the
platform-default + per-channel-override service layer
(`services/template_service.py`), and the publish-time worker wiring.
"""

import pytest

from dastyar.content import caption_rules
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.content import Content, PublishingJob
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.services import template_service, workspace_service
from dastyar.workers import tasks as worker_tasks
from tests.conftest import make_workspace_with_owner


async def _ctx_and_channel(session, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    return ctx, channel, owner


def _on(*keys: str, scope: str = caption_rules.CLEANUP_SCOPE_LINE) -> dict:
    return {key: {"enabled": True, "scope": scope} for key in keys}


# --- pure rule-engine behavior ---

def test_all_keys_are_no_op_when_config_is_empty():
    text = "سلام @user #tag https://example.com https://t.me/x"
    assert caption_rules.apply_default_cleanup_rules(text, {}) == text


def test_telegram_id_whole_line_drops_the_line():
    text = "تیتر\nاین خبر را @account فرستاد\nمتن پایانی"
    result = caption_rules.apply_default_cleanup_rules(text, _on("telegram_id"))
    assert "@account" not in result
    assert "این خبر را" not in result
    assert "تیتر" in result and "متن پایانی" in result


def test_telegram_id_match_only_keeps_the_rest_of_the_line():
    text = "این خبر را @account فرستاد"
    result = caption_rules.apply_default_cleanup_rules(text, _on("telegram_id", scope=caption_rules.CLEANUP_SCOPE_MATCH))
    assert "@account" not in result
    assert "این خبر را" in result and "فرستاد" in result


def test_hashtag_whole_line_vs_match_only():
    text = "متن خبر #فوری #مهم"
    dropped = caption_rules.apply_default_cleanup_rules(text, _on("hashtag"))
    assert dropped == ""
    stripped = caption_rules.apply_default_cleanup_rules(text, _on("hashtag", scope=caption_rules.CLEANUP_SCOPE_MATCH))
    assert "#فوری" not in stripped and "#مهم" not in stripped
    assert "متن خبر" in stripped


def test_external_link_removed_internal_link_kept_when_only_external_enabled():
    text = "سایت ما: https://example.com\nکانال ما: https://t.me/mychannel"
    result = caption_rules.apply_default_cleanup_rules(text, _on("external_link"))
    assert "example.com" not in result
    assert "t.me/mychannel" in result


def test_internal_link_removed_external_link_kept_when_only_internal_enabled():
    text = "سایت ما: https://example.com\nکانال ما: https://t.me/mychannel"
    result = caption_rules.apply_default_cleanup_rules(text, _on("internal_link"))
    assert "t.me/mychannel" not in result
    assert "example.com" in result


def test_link_match_only_keeps_the_rest_of_the_line():
    text = "ادامه در: https://example.com ادامه دارد"
    result = caption_rules.apply_default_cleanup_rules(text, _on("external_link", scope=caption_rules.CLEANUP_SCOPE_MATCH))
    assert "example.com" not in result
    assert "ادامه در:" in result and "ادامه دارد" in result


def test_link_rule_does_not_match_a_url_only_present_as_a_hyperlink_target():
    # Regression: `external_link` used to naively regex the raw line, so
    # it also matched the URL sitting inside <a href="...">, silently
    # dropping any line that contained a hyperlink even when only the
    # hyperlink rule was meant to. A URL that only exists as an href
    # target — never as visible bare text — belongs to the
    # external_hyperlink/internal_hyperlink rules alone.
    html = '<a href="https://example.com">اینجا</a> را ببینید'
    result = caption_rules.apply_default_cleanup_rules(html, _on("external_link"))
    assert result == html


def test_external_hyperlink_removed_internal_hyperlink_kept():
    html = 'برای اطلاعات بیشتر <a href="https://example.com">اینجا</a> کلیک کنید و <a href="https://t.me/mychannel">کانال ما</a> را ببینید'
    result = caption_rules.apply_default_cleanup_rules(html, _on("external_hyperlink"))
    assert result == ""  # whole line dropped since it contains an external hyperlink


def test_hyperlink_match_only_unwraps_to_the_anchor_text():
    html = 'برای اطلاعات بیشتر <a href="https://example.com">اینجا</a> کلیک کنید'
    result = caption_rules.apply_default_cleanup_rules(html, _on("external_hyperlink", scope=caption_rules.CLEANUP_SCOPE_MATCH))
    assert "<a href" not in result
    assert "اینجا" in result
    assert "برای اطلاعات بیشتر" in result and "کلیک کنید" in result


def test_internal_hyperlink_match_only_unwraps_only_the_internal_one():
    html = '<a href="https://example.com">سایت</a> و <a href="https://t.me/ch">کانال</a>'
    result = caption_rules.apply_default_cleanup_rules(html, _on("internal_hyperlink", scope=caption_rules.CLEANUP_SCOPE_MATCH))
    assert '<a href="https://example.com">سایت</a>' in result  # external hyperlink untouched
    assert 'href="https://t.me/ch"' not in result  # internal one unwrapped
    assert "کانال" in result


def test_hyperlink_rule_is_a_no_op_on_plain_text_without_anchor_tags():
    # A bare/auto-linkified URL typed directly in plain text is never
    # HTML-wrapped by Telegram — only an explicit anchor-text hyperlink
    # is, and that only survives in the HTML variant of the caption.
    text = "سایت ما https://example.com است"
    result = caption_rules.apply_default_cleanup_rules(text, _on("external_hyperlink"))
    assert result == text


def test_disabled_rule_is_skipped():
    text = "این خبر را @account فرستاد"
    config = {"telegram_id": {"enabled": False, "scope": caption_rules.CLEANUP_SCOPE_LINE}}
    assert caption_rules.apply_default_cleanup_rules(text, config) == text


def test_multiple_rules_combine():
    text = "تیتر\n@account این را فرستاد\n#فوری بود\nمتن پایانی"
    config = _on("telegram_id", "hashtag")
    result = caption_rules.apply_default_cleanup_rules(text, config)
    assert "@account" not in result and "#فوری" not in result
    assert "تیتر" in result and "متن پایانی" in result


# --- platform-default + per-channel-override service layer ---

@pytest.mark.asyncio
async def test_platform_config_defaults_all_keys_on(session):
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert set(config.keys()) == set(caption_rules.DEFAULT_CLEANUP_RULE_KEYS)
    for rule in config.values():
        assert rule == {"enabled": True, "scope": caption_rules.CLEANUP_SCOPE_LINE}


@pytest.mark.asyncio
async def test_set_platform_cleanup_rule_only_touches_that_key(session):
    await template_service.set_platform_cleanup_rule(session, "hashtag", enabled=False, scope=caption_rules.CLEANUP_SCOPE_MATCH)
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert config["hashtag"] == {"enabled": False, "scope": caption_rules.CLEANUP_SCOPE_MATCH}
    assert config["telegram_id"] == {"enabled": True, "scope": caption_rules.CLEANUP_SCOPE_LINE}


@pytest.mark.asyncio
async def test_set_platform_cleanup_rule_rejects_an_unknown_key(session):
    with pytest.raises(ValueError):
        await template_service.set_platform_cleanup_rule(session, "not_a_real_key", enabled=True)


@pytest.mark.asyncio
async def test_channel_status_is_unset_by_default(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9601)
    status = template_service.channel_cleanup_rules_status(channel)
    assert all(v is None for v in status.values())


@pytest.mark.asyncio
async def test_set_channel_cleanup_rule_overrides_only_that_channel(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9602)
    other_ctx, other_channel, other_owner = await _ctx_and_channel(session, 9603)
    await template_service.set_channel_cleanup_rule(session, channel, "external_link", enabled=True)
    assert template_service.channel_cleanup_rules_status(channel)["external_link"] == {"enabled": True, "scope": caption_rules.CLEANUP_SCOPE_LINE}
    assert template_service.channel_cleanup_rules_status(other_channel)["external_link"] is None


@pytest.mark.asyncio
async def test_clear_channel_cleanup_rule_override_reverts_to_platform_default(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9604)
    await template_service.set_channel_cleanup_rule(session, channel, "hashtag", enabled=True)
    await template_service.clear_channel_cleanup_rule_override(session, channel, "hashtag")
    assert template_service.channel_cleanup_rules_status(channel)["hashtag"] is None


@pytest.mark.asyncio
async def test_effective_config_prefers_channel_override_over_platform_default(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9605)
    await template_service.set_platform_cleanup_rule(session, "hashtag", enabled=True)
    await template_service.set_channel_cleanup_rule(session, channel, "hashtag", enabled=False)
    effective = await template_service.get_effective_cleanup_rules_config(session, channel)
    assert effective["hashtag"]["enabled"] is False


@pytest.mark.asyncio
async def test_effective_config_falls_back_to_platform_default_for_unoverridden_keys(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9606)
    await template_service.set_platform_cleanup_rule(session, "external_link", enabled=True, scope=caption_rules.CLEANUP_SCOPE_MATCH)
    effective = await template_service.get_effective_cleanup_rules_config(session, channel)
    assert effective["external_link"] == {"enabled": True, "scope": caption_rules.CLEANUP_SCOPE_MATCH}
    assert effective["telegram_id"] == {"enabled": True, "scope": caption_rules.CLEANUP_SCOPE_LINE}


# --- publish-time integration ---

@pytest.mark.asyncio
async def test_build_channel_caption_applies_the_effective_cleanup_config(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9607)
    await template_service.set_channel_cleanup_rule(session, channel, "telegram_id", enabled=True)
    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم @account این را فرستاد"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert "@account" not in caption
    assert "خبر مهم" not in caption  # whole-line scope (the default) drops the entire line


@pytest.mark.asyncio
async def test_build_channel_caption_leaves_content_untouched_when_no_rule_enabled(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9608)
    for key in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        await template_service.set_platform_cleanup_rule(session, key, enabled=False)
    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم @account این را فرستاد"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert "@account" in caption
