"""End-to-end proof that the Publishing worker applies each destination
Channel's OWN settings independently (redesign spec) rather than one
caption/config rendered once for the whole job — the actual point of the
per-channel settings screens in `bot/handlers/channel_settings.py`.
"""

from unittest.mock import AsyncMock

import pytest

import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, FormattingRuleKind
from dastyar.services import publishing_service, template_service, watermark_service, workspace_service
from tests.conftest import make_workspace_with_owner


def _mock_inline_publish(monkeypatch):
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)
    sent = []

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        sent.append((chat_id, text))
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)
    return sent


@pytest.mark.asyncio
async def test_two_channels_get_their_own_signature_and_caption_rules(session, monkeypatch):
    sent = _mock_inline_publish(monkeypatch)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6301, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    channel_a = await workspace_service.create_channel(session, ctx, name="A", chat_id="-100a")
    channel_b = await workspace_service.create_channel(session, ctx, name="B", chat_id="-100b")

    template_a = await template_service.create_template(session, ctx, name="TA", content_type=ContentType.TEXT, config={"signature": "امضای A"})
    template_b = await template_service.create_template(session, ctx, name="TB", content_type=ContentType.TEXT, config={"signature": "امضای B"})
    await workspace_service.set_channel_signature_template(session, ctx, channel_a.id, template_a.id)
    await workspace_service.set_channel_signature_template(session, ctx, channel_b.id, template_b.id)

    # a rule that only strips a phrase for channel A
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.TITLE_PHRASE_STRIP, payload={"phrase": "[A-ONLY] "}, channel_id=channel_a.id,
    )
    # a workspace-wide rule that applies to both
    await template_service.create_formatting_rule(
        session, ctx, kind=FormattingRuleKind.CAPTION_LINE_REMOVAL, payload={"phrase": "منبع: حذف‌شونده", "match": "exact"},
    )

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "[A-ONLY] خبر مشترک\nمنبع: حذف‌شونده"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel_a.id, channel_b.id])

    from dastyar.models.enums import JobStatus
    assert job.status == JobStatus.PUBLISHED

    by_chat = dict(sent)
    assert "[A-ONLY]" not in by_chat["-100a"]  # channel A's own rule stripped it
    assert "[A-ONLY]" in by_chat["-100b"]  # channel B never had that rule
    assert "منبع: حذف‌شونده" not in by_chat["-100a"]  # workspace-wide rule applies everywhere
    assert "منبع: حذف‌شونده" not in by_chat["-100b"]
    assert by_chat["-100a"].endswith("امضای A")
    assert by_chat["-100b"].endswith("امضای B")


@pytest.mark.asyncio
async def test_channel_without_its_own_signature_falls_back_to_job_template(session, monkeypatch):
    """A Channel that never configured `signature_template_id` still
    behaves exactly like before per-channel settings existed: the job's
    own explicit template_id (the old direct_content.py picker) applies.
    """
    sent = _mock_inline_publish(monkeypatch)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6302, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="C", chat_id="-100c")
    template = await template_service.create_template(session, ctx, name="Job-level", content_type=ContentType.TEXT, config={"signature": "امضای Job"})

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id], template_id=template.id)

    from dastyar.models.enums import JobStatus
    assert job.status == JobStatus.PUBLISHED
    assert sent[0][1].endswith("امضای Job")


@pytest.mark.asyncio
async def test_channels_own_plain_text_signature_wins_over_a_template(session, monkeypatch):
    """`Channel.signature_text` (the امضا screen's add/change/delete flow)
    takes priority over any Template-based signature — both the job's
    explicit template_id and the channel's own signature_template_id.
    """
    sent = _mock_inline_publish(monkeypatch)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6303, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="C", chat_id="-100d")
    template = await template_service.create_template(session, ctx, name="Job-level", content_type=ContentType.TEXT, config={"signature": "امضای Job"})
    await workspace_service.set_channel_signature_text(session, ctx, channel.id, "امضای مستقیم کانال")

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id], template_id=template.id)

    from dastyar.models.enums import JobStatus
    assert job.status == JobStatus.PUBLISHED
    assert sent[0][1].endswith("امضای مستقیم کانال")


@pytest.mark.asyncio
async def test_apply_for_channel_prefers_channel_watermark_over_workspace(session, monkeypatch):
    calls = []

    async def fake_apply_config(config, file_id):
        calls.append(config)
        return b"fake-bytes" if config and config.get("enabled") else None

    monkeypatch.setattr(watermark_service, "_apply_config", fake_apply_config)

    class FakeChannel:
        workspace_id = "ws1"
        watermark_config = {"enabled": True, "logo_file_id": "channel-logo"}

    result = await watermark_service.apply_for_channel(session, FakeChannel(), "file123")
    assert result == b"fake-bytes"
    assert calls == [{"enabled": True, "logo_file_id": "channel-logo"}]


@pytest.mark.asyncio
async def test_apply_for_channel_falls_back_to_workspace_watermark_when_unset(session, monkeypatch):
    from dastyar.services import workspace_settings_service

    await workspace_settings_service.set_setting(session, "ws2", "watermark", {"enabled": True, "logo_file_id": "workspace-logo"})

    calls = []

    async def fake_apply_config(config, file_id):
        calls.append(config)
        return b"fake-bytes" if config and config.get("enabled") else None

    monkeypatch.setattr(watermark_service, "_apply_config", fake_apply_config)

    class FakeChannel:
        workspace_id = "ws2"
        watermark_config = None

    result = await watermark_service.apply_for_channel(session, FakeChannel(), "file123")
    assert result == b"fake-bytes"
    assert calls == [{"enabled": True, "logo_file_id": "workspace-logo"}]
