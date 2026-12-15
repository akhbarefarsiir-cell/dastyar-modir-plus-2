"""SoroushClient (api.splus.ir) request shape, against a real local
aiohttp.web server — same style as test_rubika_streaming_upload.py, no
mocking of aiohttp itself — plus the publish-time relay wiring (a Channel
linked to Soroush Plus, `bot/handlers/channel_settings.py`'s `chsoroush:*`
flow) mirroring test_bale_eitaa_relay.py. The request/response shapes here
match the `aiosplus` SDK's own source (see soroush_client.py's module
docstring for why that, not soroushplus.com/p/documents, is the source of
truth): `/bot{token}/{method}` paths, and a Telegram-style
`{"ok": ..., "result"/"description"}` envelope.
"""

import io

import pytest
from aiohttp import web

import dastyar.modules.telegram_soroush.soroush_client as soroush_client_module
import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, JobStatus
from dastyar.modules.telegram_soroush.soroush_client import SoroushAPIError, SoroushClient, SoroushTransportError
from dastyar.services import module_service, publishing_service, workspace_service
from tests.conftest import make_workspace_with_owner


async def _start_app(app: web.Application):
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    return runner, f"http://127.0.0.1:{port}"


async def test_send_message_posts_the_bot_api_compatible_request_shape():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        seen["path"] = request.path
        seen["body"] = await request.json()
        return web.json_response({"ok": True, "result": {"message_id": 42}})

    app = web.Application()
    app.router.add_post("/bottok123/sendMessage", handler)
    runner, base_url = await _start_app(app)

    try:
        async with SoroushClient("tok123", base_url) as client:
            result = await client.send_message("chat-1", "<b>سلام</b>")
        assert seen["path"] == "/bottok123/sendMessage"
        assert seen["body"] == {"chat_id": "chat-1", "text": "<b>سلام</b>", "parse_mode": "HTML"}
        assert result == {"message_id": 42}
    finally:
        await runner.cleanup()


async def test_send_message_raises_api_error_on_ok_false():
    async def handler(request: web.Request) -> web.Response:
        return web.json_response({"ok": False, "description": "bot is not a member of the chat", "error_code": 403})

    app = web.Application()
    app.router.add_post("/bottok123/sendMessage", handler)
    runner, base_url = await _start_app(app)

    try:
        async with SoroushClient("tok123", base_url) as client:
            with pytest.raises(SoroushAPIError) as exc_info:
                await client.send_message("chat-1", "متن")
        assert exc_info.value.error_code == 403
    finally:
        await runner.cleanup()


async def test_send_message_raises_transport_error_on_non_json_body():
    async def handler(request: web.Request) -> web.Response:
        return web.Response(status=200, text="<html>not json</html>", content_type="text/html")

    app = web.Application()
    app.router.add_post("/badtoken/sendMessage", handler)
    runner, base_url = await _start_app(app)

    try:
        async with SoroushClient("badtoken", base_url) as client:
            with pytest.raises(SoroushTransportError):
                await client.send_message("chat-1", "متن")
    finally:
        await runner.cleanup()


async def test_send_file_stream_posts_multipart_to_the_matching_method():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        seen["path"] = request.path
        reader = await request.multipart()
        fields = {}
        while True:
            part = await reader.next()
            if part is None:
                break
            fields[part.name] = await part.read()
        seen["fields"] = fields
        return web.json_response({"ok": True, "result": {"message_id": 7}})

    app = web.Application()
    app.router.add_post("/bottok123/sendPhoto", handler)
    runner, base_url = await _start_app(app)

    try:
        async with SoroushClient("tok123", base_url) as client:
            result = await client.send_file_stream("chat-1", "PHOTO", io.BytesIO(b"fakebytes"), "pic.jpg", caption="عکس")
        assert seen["path"] == "/bottok123/sendPhoto"
        assert seen["fields"]["chat_id"] == b"chat-1"
        assert seen["fields"]["caption"] == "عکس".encode("utf-8")
        assert seen["fields"]["photo"] == b"fakebytes"
        assert result == {"message_id": 7}
    finally:
        await runner.cleanup()


# --- publish-time relay wiring ---

def _mock_inline_publish(monkeypatch):
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)


class _FakeSoroushClient:
    calls: list = []

    def __init__(self, token, api_base=soroush_client_module.DEFAULT_API_BASE, session=None, http_proxy=None):
        self.token = token

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def send_message(self, chat_id, text, *, parse_mode="HTML"):
        _FakeSoroushClient.calls.append(("text", chat_id, text, parse_mode))
        return {}

    async def send_file_stream(self, chat_id, content_type, stream, filename, *, caption="", parse_mode="HTML"):
        _FakeSoroushClient.calls.append(("file", chat_id, content_type, caption))
        return {}


async def _linked_channel(session, ctx):
    from dastyar.modules.telegram_soroush import service as soroush_service

    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_soroush", True)
    destination = await soroush_service.create_destination(session, ctx, name="SoroushDest", chat_id="sc1", bot_token_ref="soroushtok")
    return await workspace_service.set_channel_soroush_destination(session, ctx, channel.id, destination.id)


@pytest.mark.asyncio
async def test_publishing_text_relays_to_a_linked_soroush_destination_with_html_preserved(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeSoroushClient.calls = []
    monkeypatch.setattr(soroush_client_module, "SoroushClient", _FakeSoroushClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6501, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم", "text_html": "<b>خبر مهم</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeSoroushClient.calls) == 1
    kind, chat_id, text, parse_mode = _FakeSoroushClient.calls[0]
    assert kind == "text"
    assert chat_id == "sc1"
    assert "<b>خبر مهم</b>" in text  # HTML formatting preserved through the relay


@pytest.mark.asyncio
async def test_soroush_relay_failure_does_not_fail_the_telegram_publish(session, monkeypatch):
    _mock_inline_publish(monkeypatch)

    class _FailingSoroushClient(_FakeSoroushClient):
        async def send_message(self, chat_id, text, *, parse_mode="HTML"):
            raise SoroushTransportError("http://x", 500, "text/plain", "boom")

    monkeypatch.setattr(soroush_client_module, "SoroushClient", _FailingSoroushClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6502, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED  # Soroush relay failure never blocks the real Telegram publish
