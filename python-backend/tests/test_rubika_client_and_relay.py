"""RubikaClient's `metadata` formatting support and media sending, plus
the publish-time relay wiring — mirrors test_bale_eitaa_relay.py /
test_igap_client_and_relay.py's shape. `text_metadata.py`'s HTML->Metadata
conversion is tested directly (including the UTF-16 offset detail
rubika.ir/botapi/models documents), and `send_message`'s real request
JSON shape against a local aiohttp.web server (no request mocking) —
same style as test_rubika_streaming_upload.py.
"""

import contextlib
import io

import pytest
from aiohttp import web

import dastyar.modules.telegram_rubika.rubika_client as rubika_client_module
import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, JobStatus
from dastyar.modules.telegram_rubika.rubika_client import RubikaClient
from dastyar.modules.telegram_rubika.text_metadata import html_to_rubika_metadata
from dastyar.services import module_service, publishing_service, template_service, workspace_service
from tests.conftest import make_workspace_with_owner


def test_html_to_rubika_metadata_produces_the_documented_span_shape():
    plain_text, spans = html_to_rubika_metadata('<b>خبر</b> <a href="https://x.com">لینک</a>')
    assert plain_text == "خبر لینک"
    bold = next(s for s in spans if s.type == "Bold")
    assert (bold.from_index, bold.length) == (0, 3)
    link = next(s for s in spans if s.type == "Link")
    assert (link.from_index, link.length, link.link_url) == (4, 4, "https://x.com")


def test_html_to_rubika_metadata_counts_utf16_code_units_not_codepoints():
    # 🔥 (U+1F525) is an astral-plane character: 1 Python codepoint, but 2
    # UTF-16 code units — rubika.ir/botapi/models: "emoji characters count
    # as length 2". A codepoint-based offset would place "خبر" one unit
    # too early.
    plain_text, spans = html_to_rubika_metadata('🔥<b>خبر</b>')
    assert plain_text == "🔥خبر"
    bold = next(s for s in spans if s.type == "Bold")
    assert (bold.from_index, bold.length) == (2, 3)


async def _start_app(app: web.Application):
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    return runner, f"http://127.0.0.1:{port}"


async def test_send_message_posts_the_documented_metadata_shape():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        seen["body"] = await request.json()
        return web.json_response({"status": "OK", "data": {"message_id": "1"}})

    app = web.Application()
    app.router.add_post("/tok/sendMessage", handler)
    runner, base_url = await _start_app(app)

    try:
        plain_text, spans = html_to_rubika_metadata("<b>سلام</b>")
        async with RubikaClient("tok", base_url) as client:
            await client.send_message("chat-1", plain_text, metadata=spans)
        assert seen["body"]["text"] == "سلام"
        parts = seen["body"]["metadata"]["meta_data_parts"]
        assert parts == [{"type": "Bold", "from_index": 0, "length": 4}]
    finally:
        await runner.cleanup()


async def test_send_message_without_formatting_omits_metadata_entirely():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        seen["body"] = await request.json()
        return web.json_response({"status": "OK", "data": {}})

    app = web.Application()
    app.router.add_post("/tok/sendMessage", handler)
    runner, base_url = await _start_app(app)

    try:
        async with RubikaClient("tok", base_url) as client:
            await client.send_message("chat-1", "plain text")
        assert "metadata" not in seen["body"]
    finally:
        await runner.cleanup()


async def test_send_file_stream_sends_caption_as_plain_text_no_metadata_field():
    seen: dict = {}

    async def upload_handler(request: web.Request) -> web.Response:
        return web.json_response({"status": "OK", "data": {"file_id": "f1"}})

    async def send_file_handler(request: web.Request) -> web.Response:
        seen["body"] = await request.json()
        return web.json_response({"status": "OK", "data": {"message_id": "1"}})

    app = web.Application()
    app.router.add_post("/tok/requestSendFile", lambda r: web.json_response({"status": "OK", "data": {"upload_url": f"{seen['base_url']}/upload"}}))
    app.router.add_post("/upload", upload_handler)
    app.router.add_post("/tok/sendFile", send_file_handler)
    runner, base_url = await _start_app(app)
    seen["base_url"] = base_url

    try:
        async with RubikaClient("tok", base_url) as client:
            await client.send_file_stream("chat-1", "Image", io.BytesIO(b"fakebytes"), "pic.jpg", caption="<b>عکس</b>")
        assert seen["body"]["text"] == "<b>عکس</b>"  # sendFile never converts to metadata - the relay does that before calling in
        assert "metadata" not in seen["body"]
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


class _FakeRubikaClient:
    calls: list = []

    def __init__(self, token, api_base=None, session=None, http_proxy=None):
        self.token = token

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def send_message(self, chat_id, text, *, metadata=None, reply_to_message_id=None, disable_notification=False):
        _FakeRubikaClient.calls.append(("text", chat_id, text, metadata))
        return {"message_id": "1"}

    async def send_file_stream(self, chat_id, file_type, stream, filename, caption=None):
        data = stream.read() if hasattr(stream, "read") else b""
        _FakeRubikaClient.calls.append(("file", chat_id, file_type, filename, caption, data))
        return {"message_id": "1"}


async def _linked_channel(session, ctx):
    from dastyar.modules.telegram_rubika import service as rubika_service

    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_rubika", True)
    destination = await rubika_service.create_destination(session, ctx, name="RubikaDest", rubika_chat_id="rc1", bot_token_ref="rubtok")
    return await workspace_service.set_channel_rubika_destination(session, ctx, channel.id, destination.id)


@pytest.mark.asyncio
async def test_publishing_text_relays_to_rubika_with_formatting_preserved(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeRubikaClient.calls = []
    monkeypatch.setattr(rubika_client_module, "RubikaClient", _FakeRubikaClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6701, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)
    await template_service.set_channel_cleanup_rule(session, channel, "external_hyperlink", enabled=False)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم", "text_html": "<b>خبر مهم</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeRubikaClient.calls) == 1
    kind, chat_id, text, spans = _FakeRubikaClient.calls[0]
    assert kind == "text"
    assert chat_id == "rc1"
    assert "خبر مهم" in text
    assert "<b>" not in text
    assert any(s.type == "Bold" for s in spans)


@pytest.mark.asyncio
async def test_publishing_a_photo_relays_to_rubika_with_the_downloaded_bytes(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeRubikaClient.calls = []
    monkeypatch.setattr(rubika_client_module, "RubikaClient", _FakeRubikaClient)

    async def fake_send_photo(chat_id, file_id, caption=None):
        return {"message_id": 1}

    @contextlib.asynccontextmanager
    async def fake_open_file_stream(file_id):
        assert file_id == "tg-file-1"
        yield io.BytesIO(b"the actual photo bytes")

    async def fake_apply_for_channel(session, channel, file_id):
        return None

    monkeypatch.setitem(worker_tasks._SENDERS_BY_CONTENT_TYPE, ContentType.PHOTO, fake_send_photo)
    monkeypatch.setattr(worker_tasks, "open_file_stream", fake_open_file_stream)
    monkeypatch.setattr(worker_tasks.watermark_service, "apply_for_channel", fake_apply_for_channel)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6702, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.PHOTO, raw_payload={"file_id": "tg-file-1", "caption": "<b>عکس خبر</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeRubikaClient.calls) == 1
    kind, chat_id, file_type, filename, caption, data = _FakeRubikaClient.calls[0]
    assert kind == "file"
    assert chat_id == "rc1"
    assert file_type == "Image"
    assert filename == "photo.jpg"
    assert data == b"the actual photo bytes"
    assert "عکس خبر" in caption
    assert "<b>" not in caption  # captions are plain text on Rubika - no metadata support on sendFile


@pytest.mark.asyncio
async def test_publishing_a_video_relays_to_rubika_with_the_downloaded_bytes(session, monkeypatch):
    """Same code path as the photo relay test above (`_RUBIKA_FILE_TYPE_BY_
    CONTENT_TYPE`/`_RELAY_FILENAME_BY_CONTENT_TYPE` are keyed generically by
    ContentType), but exercised explicitly for VIDEO since nothing else in
    this suite pins that specific mapping down.
    """
    _mock_inline_publish(monkeypatch)
    _FakeRubikaClient.calls = []
    monkeypatch.setattr(rubika_client_module, "RubikaClient", _FakeRubikaClient)

    async def fake_send_video(chat_id, file_id, caption=None):
        return {"message_id": 1}

    @contextlib.asynccontextmanager
    async def fake_open_file_stream(file_id):
        assert file_id == "tg-file-2"
        yield io.BytesIO(b"the actual video bytes")

    async def fake_apply_for_channel(session, channel, file_id):
        return None

    monkeypatch.setitem(worker_tasks._SENDERS_BY_CONTENT_TYPE, ContentType.VIDEO, fake_send_video)
    monkeypatch.setattr(worker_tasks, "open_file_stream", fake_open_file_stream)
    monkeypatch.setattr(worker_tasks.watermark_service, "apply_for_channel", fake_apply_for_channel)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6704, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.VIDEO, raw_payload={"file_id": "tg-file-2", "caption": "<b>ویدیوی خبر</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeRubikaClient.calls) == 1
    kind, chat_id, file_type, filename, caption, data = _FakeRubikaClient.calls[0]
    assert kind == "file"
    assert chat_id == "rc1"
    assert file_type == "Video"
    assert filename == "video.mp4"
    assert data == b"the actual video bytes"
    assert "ویدیوی خبر" in caption
    assert "<b>" not in caption


@pytest.mark.asyncio
async def test_rubika_relay_failure_does_not_fail_the_telegram_publish(session, monkeypatch):
    _mock_inline_publish(monkeypatch)

    class _FailingRubikaClient(_FakeRubikaClient):
        async def send_message(self, chat_id, text, *, metadata=None, reply_to_message_id=None, disable_notification=False):
            from dastyar.modules.telegram_rubika.rubika_client import RubikaTransportError

            raise RubikaTransportError("http://x", 500, "text/plain", "boom")

    monkeypatch.setattr(rubika_client_module, "RubikaClient", _FailingRubikaClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6703, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED  # Rubika relay failure never blocks the real Telegram publish
