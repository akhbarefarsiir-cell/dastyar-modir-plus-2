"""A Channel linked to Bale/Eitaa (`bot/handlers/channel_settings.py`'s
`chbale:*`/`cheitaa:*` flow) must relay published TEXT content to both,
with Telegram-style bold/link formatting preserved — Bale gets the same
HTML this codebase already publishes to Telegram with; Eitaa gets it
converted to eitaayar's own markdown-ish syntax
(`content/messenger_formatting.html_to_eitaa_markdown`). A relay failure
must never fail the Telegram publish itself.
"""

from unittest.mock import AsyncMock

import pytest

import dastyar.modules.telegram_bale.bale_client as bale_client_module
import dastyar.modules.telegram_eitaa.eitaa_client as eitaa_client_module
import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, JobStatus
from dastyar.services import module_service, publishing_service, template_service, workspace_service
from tests.conftest import make_workspace_with_owner


def _mock_inline_publish(monkeypatch):
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)


class _FakeBaleClient:
    calls: list = []

    def __init__(self, token, api_base=bale_client_module.DEFAULT_API_BASE, session=None, http_proxy=None):
        self.token = token

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def send_message(self, chat_id, text, *, parse_mode="HTML"):
        _FakeBaleClient.calls.append((chat_id, text, parse_mode))
        return {}


class _FakeEitaaClient:
    calls: list = []

    def __init__(self, token, api_base=eitaa_client_module.DEFAULT_API_BASE, session=None, http_proxy=None):
        self.token = token

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def send_message(self, chat_id, text):
        _FakeEitaaClient.calls.append((chat_id, text))
        return {}


async def _linked_channel(session, ctx, *, telegram_user_id: int):
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_bale", True)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_eitaa", True)

    from dastyar.modules.telegram_bale import service as bale_service
    from dastyar.modules.telegram_eitaa import service as eitaa_service

    bale_destination = await bale_service.create_destination(session, ctx, name="BaleDest", chat_id="bc1", bot_token_ref="baletok")
    eitaa_destination = await eitaa_service.create_destination(session, ctx, name="EitaaDest", chat_id="ec1", bot_token_ref="bot1:eitaatok")
    channel = await workspace_service.set_channel_bale_destination(session, ctx, channel.id, bale_destination.id)
    channel = await workspace_service.set_channel_eitaa_destination(session, ctx, channel.id, eitaa_destination.id)
    return channel


@pytest.mark.asyncio
async def test_bold_and_link_formatting_survive_the_bale_relay(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeBaleClient.calls = []
    _FakeEitaaClient.calls = []
    monkeypatch.setattr(bale_client_module, "BaleClient", _FakeBaleClient)
    monkeypatch.setattr(eitaa_client_module, "EitaaClient", _FakeEitaaClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6401, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx, telegram_user_id=6401)
    # This test is about whether HTML formatting survives the relay pipe,
    # not about "🧹 پاکسازی پیش‌فرض متن" — the six default cleanup rules
    # are on by default and would otherwise strip this hyperlink's whole
    # line before it ever reaches Bale/Eitaa.
    await template_service.set_channel_cleanup_rule(session, channel, "external_hyperlink", enabled=False)

    html_text = '<b>خبر مهم</b>\n<a href="https://example.com">اینجا</a>'
    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم\nاینجا", "text_html": html_text},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    assert job.status == JobStatus.PUBLISHED

    assert len(_FakeBaleClient.calls) == 1
    bale_chat_id, bale_text, bale_parse_mode = _FakeBaleClient.calls[0]
    assert bale_chat_id == "bc1"
    assert bale_parse_mode == "HTML"
    assert "<b>خبر مهم</b>" in bale_text
    assert '<a href="https://example.com">اینجا</a>' in bale_text

    assert len(_FakeEitaaClient.calls) == 1
    eitaa_chat_id, eitaa_text = _FakeEitaaClient.calls[0]
    assert eitaa_chat_id == "ec1"
    assert "**خبر مهم**" in eitaa_text
    assert "[اینجا](https://example.com)" in eitaa_text
    assert "<b>" not in eitaa_text  # never leaks raw HTML into the Eitaa message


@pytest.mark.asyncio
async def test_bale_relay_failure_does_not_fail_the_telegram_publish(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeEitaaClient.calls = []

    class _FailingBaleClient(_FakeBaleClient):
        async def send_message(self, chat_id, text, *, parse_mode="HTML"):
            from dastyar.modules.telegram_bale.bale_client import BaleTransportError

            raise BaleTransportError("http://x", 500, "text/plain", "boom")

    monkeypatch.setattr(bale_client_module, "BaleClient", _FailingBaleClient)
    monkeypatch.setattr(eitaa_client_module, "EitaaClient", _FakeEitaaClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6402, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx, telegram_user_id=6402)

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED  # Bale relay failure never blocks the real Telegram publish
    assert len(_FakeEitaaClient.calls) == 1  # the Eitaa relay still ran independently
