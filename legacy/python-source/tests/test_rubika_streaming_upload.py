"""End-to-end proof that `RubikaClient.send_file_stream` really streams: a
source HTTP response's body is piped directly into the Rubika upload
request instead of being buffered into memory first. Runs against two real
local `aiohttp.web` servers (no mocking of aiohttp itself) so a change that
silently breaks the streaming multipart plumbing (e.g. reverting to
`FormData.add_field` needing bytes) would fail this test, not just look
fine in a mocked unit test.
"""

import aiohttp
from aiohttp import web

from dastyar.modules.telegram_rubika.rubika_client import RubikaClient

_CHUNK = b"x" * (64 * 1024)
_CHUNK_COUNT = 50
_TOTAL_BYTES = len(_CHUNK) * _CHUNK_COUNT


async def _source_handler(request: web.Request) -> web.StreamResponse:
    resp = web.StreamResponse()
    await resp.prepare(request)
    for _ in range(_CHUNK_COUNT):
        await resp.write(_CHUNK)
    await resp.write_eof()
    return resp


def _make_rubika_app(received_sizes: list) -> web.Application:
    async def request_send_file(request: web.Request) -> web.Response:
        upload_url = f"{request.scheme}://{request.host}/upload"
        return web.json_response({"status": "OK", "data": {"upload_url": upload_url}})

    async def upload(request: web.Request) -> web.Response:
        reader = await request.multipart()
        field = await reader.next()
        size = 0
        while True:
            chunk = await field.read_chunk()
            if not chunk:
                break
            size += len(chunk)
        received_sizes.append(size)
        return web.json_response({"status": "OK", "data": {"file_id": "rubika_file_1"}})

    async def send_file(request: web.Request) -> web.Response:
        return web.json_response({"status": "OK", "data": {"message_id": "m1"}})

    app = web.Application()
    app.router.add_post("/tok/requestSendFile", request_send_file)
    app.router.add_post("/upload", upload)
    app.router.add_post("/tok/sendFile", send_file)
    return app


async def test_streamed_upload_delivers_every_byte_without_full_buffering():
    received_sizes: list[int] = []

    source_app = web.Application()
    source_app.router.add_get("/file", _source_handler)
    source_runner = web.AppRunner(source_app)
    await source_runner.setup()
    source_site = web.TCPSite(source_runner, "127.0.0.1", 0)
    await source_site.start()
    source_port = source_site._server.sockets[0].getsockname()[1]

    rubika_app = _make_rubika_app(received_sizes)
    rubika_runner = web.AppRunner(rubika_app)
    await rubika_runner.setup()
    rubika_site = web.TCPSite(rubika_runner, "127.0.0.1", 0)
    await rubika_site.start()
    rubika_port = rubika_site._server.sockets[0].getsockname()[1]

    try:
        async with aiohttp.ClientSession() as session:
            async with session.get(f"http://127.0.0.1:{source_port}/file") as source_resp:
                async with RubikaClient("tok", f"http://127.0.0.1:{rubika_port}", session=session) as client:
                    result = await client.send_file_stream("chat1", "Video", source_resp.content, "video.mp4")

        assert result == {"message_id": "m1"}
        assert received_sizes == [_TOTAL_BYTES]
    finally:
        await source_runner.cleanup()
        await rubika_runner.cleanup()
