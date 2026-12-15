"""IgapClient (api.igap.net) request shape, against a real local
aiohttp.web server — same style as test_rubika_streaming_upload.py, no
mocking of aiohttp itself, but here decoding/encoding real Protocol
Buffers messages (`ChannelSendMessage`/`ChannelSendMessageResponse`/
`ErrorResponse`, generated from iGap's own public `.proto` schemas — see
`igap_client.py`'s module docstring) instead of JSON. Also the
publish-time relay wiring, mirroring test_bale_eitaa_relay.py.
"""

import pytest
from aiohttp import web

import dastyar.modules.telegram_igap.igap_client as igap_client_module
import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType, JobStatus
from dastyar.modules.telegram_igap.igap_client import IgapAPIError, IgapClient, IgapTransportError
from dastyar.modules.telegram_igap.proto import ChannelSendMessage_pb2 as csm_pb2
from dastyar.modules.telegram_igap.proto import Error_pb2 as error_pb2
from dastyar.modules.telegram_igap.proto import FileUpload_pb2 as file_upload_pb2
from dastyar.modules.telegram_igap.proto import FileUploadInit_pb2 as file_upload_init_pb2
from dastyar.modules.telegram_igap.proto import FileUploadOption_pb2 as file_upload_option_pb2
from dastyar.modules.telegram_igap.proto import FileUploadStatus_pb2 as file_upload_status_pb2
from dastyar.modules.telegram_igap.proto import Global_pb2 as global_pb2
from dastyar.modules.telegram_igap.text_signs import html_to_igap_text_signs
from dastyar.services import module_service, publishing_service, workspace_service
from tests.conftest import make_workspace_with_owner


async def _start_app(app: web.Application):
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    return runner, f"http://127.0.0.1:{port}"


async def test_send_channel_message_posts_the_documented_binary_request():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        seen["action_id"] = request.query.get("actionId")
        seen["auth"] = request.headers.get("Authorization")
        raw = await request.read()
        parsed = csm_pb2.ChannelSendMessage()
        parsed.ParseFromString(raw)
        seen["room_id"] = parsed.room_id
        seen["message"] = parsed.message
        seen["message_type"] = parsed.message_type

        resp = csm_pb2.ChannelSendMessageResponse()
        resp.room_id = parsed.room_id
        resp.room_message.message_id = 999
        return web.Response(body=resp.SerializeToString(), status=200)

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("mytoken", base_url) as client:
            result = await client.send_channel_message("42", "سلام دنیا")
        assert seen["action_id"] == "410"
        assert seen["auth"] == "Bearer mytoken"
        assert seen["room_id"] == 42
        assert seen["message"] == "سلام دنیا"
        assert seen["message_type"] == global_pb2.TEXT
        assert result == {"room_id": 42, "message_id": 999}
    finally:
        await runner.cleanup()


async def test_send_channel_message_carries_text_signs_for_formatting():
    seen: dict = {}

    async def handler(request: web.Request) -> web.Response:
        raw = await request.read()
        parsed = csm_pb2.ChannelSendMessage()
        parsed.ParseFromString(raw)
        seen["signs"] = [(s.type, s.start_index, s.end_index, s.link) for s in parsed.text_signs.text_sign]
        resp = csm_pb2.ChannelSendMessageResponse()
        return web.Response(body=resp.SerializeToString(), status=200)

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        plain_text, spans = html_to_igap_text_signs('<b>خبر</b> <a href="https://x.com">لینک</a>')
        async with IgapClient("tok", base_url) as client:
            await client.send_channel_message("1", plain_text, text_signs=spans)
        assert (global_pb2.TextSigns.TextSign.BOLD, 0, 3, "") in seen["signs"]
        assert (global_pb2.TextSigns.TextSign.TEXT_URL, 4, 8, "https://x.com") in seen["signs"]
    finally:
        await runner.cleanup()


async def test_send_channel_message_raises_api_error_on_non_2xx_with_parseable_body():
    async def handler(request: web.Request) -> web.Response:
        err = error_pb2.ErrorResponse()
        err.major_code = 4
        err.minor_code = 12
        err.message = "bot is not admin of this room"
        return web.Response(body=err.SerializeToString(), status=403)

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("badtoken", base_url) as client:
            with pytest.raises(IgapAPIError) as exc_info:
                await client.send_channel_message("1", "متن")
        assert exc_info.value.major_code == 4
        assert exc_info.value.minor_code == 12
    finally:
        await runner.cleanup()


async def test_send_channel_message_raises_transport_error_on_unparseable_error_body():
    async def handler(request: web.Request) -> web.Response:
        return web.Response(body=b"<html>not protobuf</html>", status=500)

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("tok", base_url) as client:
            with pytest.raises(IgapTransportError):
                await client.send_channel_message("1", "متن")
    finally:
        await runner.cleanup()


async def test_send_channel_message_rejects_a_non_numeric_room_id_without_any_network_call():
    async def handler(request: web.Request) -> web.Response:
        raise AssertionError("should never be called — invalid room_id must fail before any request")

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("tok", base_url) as client:
            with pytest.raises(IgapAPIError):
                await client.send_channel_message("not-a-number", "متن")
    finally:
        await runner.cleanup()


# --- photo/video (chunked file-upload flow: 700/701/702/703, then 410) ---

def _upload_flow_app(*, on_send_channel_message=None):
    """A real local server implementing the documented 700-703 flow plus
    410, reassembling whatever bytes were uploaded in `seen["uploaded"]`
    so a test can assert the reassembled bytes match the original file —
    the actual point of a chunked upload being correct.
    """
    seen: dict = {"actions": [], "uploaded": bytearray(), "init": None, "send": None}

    async def handler(request: web.Request) -> web.Response:
        action_id = int(request.query["actionId"])
        seen["actions"].append(action_id)
        raw = await request.read()

        if action_id == 700:
            resp = file_upload_option_pb2.FileUploadOptionResponse()
            resp.first_bytes_limit = 0
            resp.last_bytes_limit = 0
            resp.max_connection = 1
            return web.Response(body=resp.SerializeToString(), status=200)

        if action_id == 701:
            init = file_upload_init_pb2.FileUploadInit()
            init.ParseFromString(raw)
            seen["init"] = init
            resp = file_upload_init_pb2.FileUploadInitResponse()
            resp.token = "server-token"
            resp.offset = 0
            resp.limit = 4  # deliberately small, to force a multi-chunk loop
            return web.Response(body=resp.SerializeToString(), status=200)

        if action_id == 702:
            up = file_upload_pb2.FileUpload()
            up.ParseFromString(raw)
            assert up.token == "server-token"
            assert up.offset == len(seen["uploaded"])  # chunks must arrive in order
            seen["uploaded"].extend(up.bytes)
            resp = file_upload_pb2.FileUploadResponse()
            resp.next_offset = len(seen["uploaded"])
            resp.next_limit = 4
            return web.Response(body=resp.SerializeToString(), status=200)

        if action_id == 703:
            resp = file_upload_status_pb2.FileUploadStatusResponse()
            # PROCESSING on the first poll, PROCESSED on the second — exercises the poll loop for real.
            polls_so_far = seen["actions"].count(703)
            resp.status = (
                file_upload_status_pb2.FileUploadStatusResponse.PROCESSING if polls_so_far <= 1
                else file_upload_status_pb2.FileUploadStatusResponse.PROCESSED
            )
            resp.recheck_delay_ms = 1
            return web.Response(body=resp.SerializeToString(), status=200)

        if action_id == 410:
            send = csm_pb2.ChannelSendMessage()
            send.ParseFromString(raw)
            seen["send"] = send
            if on_send_channel_message:
                on_send_channel_message(send)
            resp = csm_pb2.ChannelSendMessageResponse()
            resp.room_id = send.room_id
            resp.room_message.message_id = 999
            return web.Response(body=resp.SerializeToString(), status=200)

        raise AssertionError(f"unexpected actionId={action_id}")

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    return app, seen


async def test_send_channel_photo_runs_the_full_upload_chain_correctly():
    app, seen = _upload_flow_app()
    runner, base_url = await _start_app(app)
    file_bytes = b"0123456789"  # 10 bytes, forces 3 chunks at the server's 4-byte limit

    try:
        async with IgapClient("tok", base_url) as client:
            result = await client.send_channel_photo("42", file_bytes, "pic.jpg", caption="عکس خبر")
        assert seen["actions"][:5] == [700, 701, 702, 702, 702]
        assert 703 in seen["actions"] and 410 in seen["actions"]
        assert bytes(seen["uploaded"]) == file_bytes  # chunks reassemble to the exact original bytes
        assert seen["init"].file_name == "pic.jpg"
        assert seen["init"].size == len(file_bytes)
        assert seen["send"].attachment == "server-token"
        assert seen["send"].message_type == global_pb2.IMAGE_TEXT  # has a caption, so *_TEXT variant
        assert seen["send"].message == "عکس خبر"
        assert result == {"room_id": 42, "message_id": 999}
    finally:
        await runner.cleanup()


async def test_send_channel_video_without_caption_uses_the_bare_video_type():
    app, seen = _upload_flow_app()
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("tok", base_url) as client:
            await client.send_channel_video("42", b"video bytes", "clip.mp4")
        assert seen["send"].message_type == global_pb2.VIDEO  # no caption -> bare (not *_TEXT) variant
        assert seen["send"].message == ""
    finally:
        await runner.cleanup()


async def test_upload_flow_raises_api_error_when_status_stays_corrupted():
    async def handler(request: web.Request) -> web.Response:
        action_id = int(request.query["actionId"])
        if action_id == 700:
            return web.Response(body=file_upload_option_pb2.FileUploadOptionResponse().SerializeToString(), status=200)
        if action_id == 701:
            resp = file_upload_init_pb2.FileUploadInitResponse()
            resp.token = "tok"
            return web.Response(body=resp.SerializeToString(), status=200)
        if action_id == 703:
            resp = file_upload_status_pb2.FileUploadStatusResponse()
            resp.status = file_upload_status_pb2.FileUploadStatusResponse.CORRUPTED
            return web.Response(body=resp.SerializeToString(), status=200)
        raise AssertionError(f"unexpected actionId={action_id} for a zero-byte file")

    app = web.Application()
    app.router.add_post("/botland/v1/api", handler)
    runner, base_url = await _start_app(app)

    try:
        async with IgapClient("tok", base_url) as client:
            with pytest.raises(IgapAPIError, match="CORRUPTED"):
                await client.send_channel_photo("42", b"", "empty.jpg")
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


class _FakeIgapClient:
    calls: list = []

    def __init__(self, token, api_base=igap_client_module.DEFAULT_API_BASE, session=None, http_proxy=None):
        self.token = token

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return None

    async def send_channel_message(self, room_id, text, *, text_signs=None):
        _FakeIgapClient.calls.append(("text", room_id, text, text_signs))
        return {"room_id": room_id, "message_id": 1}

    async def send_channel_photo(self, room_id, data, file_name, *, caption="", text_signs=None):
        _FakeIgapClient.calls.append(("photo", room_id, data, file_name, caption, text_signs))
        return {"room_id": room_id, "message_id": 1}

    async def send_channel_video(self, room_id, data, file_name, *, caption="", text_signs=None):
        _FakeIgapClient.calls.append(("video", room_id, data, file_name, caption, text_signs))
        return {"room_id": room_id, "message_id": 1}


async def _linked_channel(session, ctx):
    from dastyar.modules.telegram_igap import service as igap_service

    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, "telegram_igap", True)
    destination = await igap_service.create_destination(session, ctx, name="IgapDest", room_id="777", bot_token_ref="igaptok")
    return await workspace_service.set_channel_igap_destination(session, ctx, channel.id, destination.id)


@pytest.mark.asyncio
async def test_publishing_text_relays_to_a_linked_igap_destination_with_formatting_preserved(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeIgapClient.calls = []
    monkeypatch.setattr(igap_client_module, "IgapClient", _FakeIgapClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6601, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم", "text_html": "<b>خبر مهم</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeIgapClient.calls) == 1
    kind, room_id, text, spans = _FakeIgapClient.calls[0]
    assert kind == "text"
    assert room_id == "777"
    assert "خبر مهم" in text
    assert "<b>" not in text  # HTML tags never leak into iGap's plain-text field
    assert any(s.type == "BOLD" for s in spans)  # formatting preserved as a text_sign instead


@pytest.mark.asyncio
async def test_igap_relay_failure_does_not_fail_the_telegram_publish(session, monkeypatch):
    _mock_inline_publish(monkeypatch)

    class _FailingIgapClient(_FakeIgapClient):
        async def send_channel_message(self, room_id, text, *, text_signs=None):
            raise IgapTransportError("http://x", 500, "text/plain", b"boom")

    monkeypatch.setattr(igap_client_module, "IgapClient", _FailingIgapClient)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6602, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED  # iGap relay failure never blocks the real Telegram publish


@pytest.mark.asyncio
async def test_publishing_a_photo_relays_to_igap_with_the_downloaded_bytes(session, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _FakeIgapClient.calls = []
    monkeypatch.setattr(igap_client_module, "IgapClient", _FakeIgapClient)

    async def fake_send_photo(chat_id, file_id, caption=None):
        return {"message_id": 1}

    async def fake_download_file_bytes(file_id):
        assert file_id == "tg-file-1"
        return b"the actual photo bytes"

    async def fake_apply_for_channel(session, channel, file_id):
        return None  # watermarking is irrelevant to this test, and would otherwise try a real Telegram call

    # `_SENDERS_BY_CONTENT_TYPE` captures `send_photo` by direct reference
    # at module-import time, so patching the `worker_tasks.send_photo`
    # name alone wouldn't reach the dict entry `_send_content` actually
    # calls — patch the dict entry itself instead.
    monkeypatch.setitem(worker_tasks._SENDERS_BY_CONTENT_TYPE, ContentType.PHOTO, fake_send_photo)
    monkeypatch.setattr(worker_tasks, "download_file_bytes", fake_download_file_bytes)
    monkeypatch.setattr(worker_tasks.watermark_service, "apply_for_channel", fake_apply_for_channel)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6603, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await _linked_channel(session, ctx)

    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.PHOTO, raw_payload={"file_id": "tg-file-1", "caption": "<b>عکس خبر</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert len(_FakeIgapClient.calls) == 1
    kind, room_id, data, file_name, caption, spans = _FakeIgapClient.calls[0]
    assert kind == "photo"
    assert room_id == "777"
    assert data == b"the actual photo bytes"  # the real downloaded bytes, not the Telegram file_id
    assert file_name == "photo.jpg"
    assert "عکس خبر" in caption
    assert "<b>" not in caption
    assert any(s.type == "BOLD" for s in spans)
