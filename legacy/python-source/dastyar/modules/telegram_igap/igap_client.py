"""Async client for iGap's (آیگپ) Bot API — fundamentally different from
Rubika/Bale/Eitaa/Soroush Plus: those are Telegram-Bot-API-style JSON over
per-method HTTP paths; iGap posts a **binary Protocol Buffers message** to
one fixed endpoint, selecting the operation via an `actionId` query
parameter (confirmed straight from iGap's own docs, pasted by the
platform owner, plus the real `.proto` schemas fetched from iGap's public
reference implementation, github.com/KianIranian-STDG/iGap-API — see
`proto/NOTICE.md` for the exact sources, their license, and the platform
owner's explicit approval to reuse them beyond just field numbers).

Only channel messaging is implemented (`ChannelSendMessage`, actionId
410) — matching this codebase's "🔄 اتصال به پیام‌رسان‌های داخلی" pattern,
which always bridges a Telegram Channel to one destination chat on the
other platform. iGap's chat/group actions (`ChatSendMessage` 201,
`GroupSendMessage` 310) use different proto messages and are not wired up
here.

Text formatting IS preserved (bold/italic/underline/strike/links), via
`text_signs.py`'s HTML→`TextSigns` conversion — iGap represents
formatting as a list of (type, start, end, link) spans over plain text
rather than inline markup, unlike Bale/Soroush Plus's `parse_mode=HTML`.

Photo/video sending IS implemented (`send_channel_photo`/
`send_channel_video`), via the chunked upload flow iGap's general
reference client implementation documents (`FileUploadOption`(700)→
`FileUploadInit`(701)→`FileUpload`(702, looped)→`FileUploadStatus`(703,
polled) — the resulting token becomes `ChannelSendMessage.attachment`).
Important caveat on how confirmed this actually is: `docs.igap.net`
itself never documents outbound attachment upload for bots at all, only
this reference client's general (non-bot-specific) protocol does — and
what's independently verified live against the real API, by the platform
owner, using this exact bot token, is only that actionId 700
(`FileUploadOption`) responds with a real, correctly-decoding
`FileUploadOptionResponse` (`first_bytes_limit=0`, `last_bytes_limit=0`,
`max_connection=1`) rather than a bare rejection. Steps 701-703 and an
actual IMAGE `ChannelSendMessage` landing in a channel were NOT
live-verified before this was written (blocked on the platform owner
being unable to get the bot admin-authorized against any of their
channels through iGap's own app UI — a separate, unresolved problem on
iGap's side, not a code problem here). `file_hash` (`FileUploadInit`'s
field 5, `bytes`) is sent as a raw SHA-256 digest of the whole file —
iGap's docs don't specify a hash algorithm anywhere, SHA-256 is this
client's own choice, undocumented and unconfirmed.

Response handling: unlike the JSON APIs, there's no confirmed way to
distinguish a genuine `ChannelSendMessageResponse` from garbage by parsing
alone (protobuf's wire format doesn't reject unexpected bytes the way
JSON parsing does) — so, like every other client in this codebase facing
an unconfirmed envelope, the HTTP status code is what's trusted: 2xx is
parsed as `ChannelSendMessageResponse`, anything else as `ErrorResponse`
(falling back to a raw-body transport error if even that doesn't parse).
Only `google.protobuf`'s own `DecodeError` is caught narrowly — never a
bare `except Exception` — so a real bug elsewhere doesn't get silently
swallowed as a fake "iGap error".
"""

from __future__ import annotations

import asyncio
import hashlib
from typing import Any

import aiohttp
from google.protobuf.message import DecodeError
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from dastyar.modules.telegram_igap.proto import ChannelSendMessage_pb2 as csm_pb2
from dastyar.modules.telegram_igap.proto import Error_pb2 as error_pb2
from dastyar.modules.telegram_igap.proto import FileUpload_pb2 as file_upload_pb2
from dastyar.modules.telegram_igap.proto import FileUploadInit_pb2 as file_upload_init_pb2
from dastyar.modules.telegram_igap.proto import FileUploadOption_pb2 as file_upload_option_pb2
from dastyar.modules.telegram_igap.proto import FileUploadStatus_pb2 as file_upload_status_pb2
from dastyar.modules.telegram_igap.proto import Global_pb2 as global_pb2
from dastyar.modules.telegram_igap.text_signs import TextSignSpan

DEFAULT_API_BASE = "https://api.igap.net"
_SEND_MESSAGE_PATH = "/botland/v1/api"
_CHANNEL_SEND_MESSAGE_ACTION_ID = 410
_FILE_UPLOAD_OPTION_ACTION_ID = 700
_FILE_UPLOAD_INIT_ACTION_ID = 701
_FILE_UPLOAD_ACTION_ID = 702
_FILE_UPLOAD_STATUS_ACTION_ID = 703
_MAX_UPLOAD_CHUNKS = 10_000  # safety bound, not a real-world expectation
_MAX_STATUS_POLLS = 30
_FALLBACK_CHUNK_SIZE = 65_536  # used only if the server doesn't say a limit

_SIGN_TYPE_ENUM = {
    "BOLD": global_pb2.TextSigns.TextSign.BOLD,
    "ITALIC": global_pb2.TextSigns.TextSign.ITALIC,
    "UNDERLINE": global_pb2.TextSigns.TextSign.UNDERLINE,
    "STRIKE": global_pb2.TextSigns.TextSign.STRIKE,
    "TEXT_URL": global_pb2.TextSigns.TextSign.TEXT_URL,
    "CODE": global_pb2.TextSigns.TextSign.CODE,
}


class IgapTransportError(Exception):
    """The response wasn't a parseable `ErrorResponse` either — an HTML
    error page, an empty body, a wrong base URL, or a 2xx body that
    doesn't decode as `ChannelSendMessageResponse`. Raw body kept for
    diagnostics, same shape as every other client's *TransportError here.
    """

    def __init__(self, url: str, http_status: int, content_type: str | None, body: bytes):
        self.url = url
        self.http_status = http_status
        self.content_type = content_type
        self.body = body
        snippet = body[:300]
        super().__init__(f"iGap response was not usable. url={url} http_status={http_status} content_type={content_type} body[:300]={snippet!r}")


class IgapAPIError(Exception):
    def __init__(self, message: str | None, major_code: int | None = None, minor_code: int | None = None):
        self.message_text = message
        self.major_code = major_code
        self.minor_code = minor_code
        super().__init__(f"iGap API error: {major_code}/{minor_code} - {message}")


class IgapClient:
    def __init__(
        self,
        token: str,
        api_base: str = DEFAULT_API_BASE,
        session: aiohttp.ClientSession | None = None,
        http_proxy: str | None = None,
    ):
        self._token = token
        self._base = api_base.rstrip("/")
        self._session = session
        self._owns_session = session is None
        self._http_proxy = http_proxy

    async def __aenter__(self) -> "IgapClient":
        if self._session is None:
            self._session = aiohttp.ClientSession()
        return self

    async def __aexit__(self, *exc):
        if self._owns_session and self._session:
            await self._session.close()

    @staticmethod
    def _is_retryable(exc: BaseException) -> bool:
        if isinstance(exc, aiohttp.ClientError):
            return True
        if isinstance(exc, IgapTransportError):
            return exc.http_status >= 500
        return False

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1, min=1, max=15),
        retry=retry_if_exception(_is_retryable),
    )
    async def _post_action(self, action_id: int, body: bytes) -> bytes:
        assert self._session is not None, "use `async with IgapClient(...)`"
        url = f"{self._base}{_SEND_MESSAGE_PATH}"
        headers = {"Authorization": f"Bearer {self._token}", "Content-Type": "application/octet-stream"}
        async with self._session.post(
            url, params={"actionId": action_id}, data=body, headers=headers,
            timeout=aiohttp.ClientTimeout(total=30), proxy=self._http_proxy,
        ) as resp:
            raw = await resp.read()
            http_status = resp.status
            content_type = resp.headers.get("Content-Type")

        if 200 <= http_status < 300:
            return raw

        try:
            error = error_pb2.ErrorResponse()
            error.ParseFromString(raw)
        except DecodeError:
            raise IgapTransportError(url, http_status, content_type, raw) from None
        raise IgapAPIError(error.message or None, error.major_code, error.minor_code)

    async def send_channel_message(self, room_id: str, text: str, *, text_signs: list[TextSignSpan] | None = None) -> dict[str, Any]:
        try:
            numeric_room_id = int(room_id)
        except (TypeError, ValueError):
            raise IgapAPIError(f"room_id باید یک عدد باشد، نه {room_id!r}") from None

        message = csm_pb2.ChannelSendMessage()
        message.message_type = global_pb2.TEXT
        message.room_id = numeric_room_id
        message.message = text
        for span in text_signs or []:
            enum_value = _SIGN_TYPE_ENUM.get(span.type)
            if enum_value is None:
                continue
            sign = message.text_signs.text_sign.add()
            sign.type = enum_value
            sign.start_index = span.start_index
            sign.end_index = span.end_index
            if span.link:
                sign.link = span.link

        raw_response = await self._post_action(_CHANNEL_SEND_MESSAGE_ACTION_ID, message.SerializeToString())

        response = csm_pb2.ChannelSendMessageResponse()
        try:
            response.ParseFromString(raw_response)
        except DecodeError:
            raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", raw_response) from None
        return {"room_id": response.room_id, "message_id": response.room_message.message_id}

    async def _upload_file(self, data: bytes, file_name: str) -> str:
        """Runs the FileUploadOption(700)->FileUploadInit(701)->
        FileUpload(702, looped)->FileUploadStatus(703, polled) flow and
        returns the resulting token, for use as
        `ChannelSendMessage.attachment`. See this module's own docstring
        for exactly what is and isn't independently confirmed here.
        """
        option = file_upload_option_pb2.FileUploadOption()
        option.size = len(data)
        option_raw = await self._post_action(_FILE_UPLOAD_OPTION_ACTION_ID, option.SerializeToString())
        option_response = file_upload_option_pb2.FileUploadOptionResponse()
        try:
            option_response.ParseFromString(option_raw)
        except DecodeError:
            raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", option_raw) from None

        first_bytes = data[: option_response.first_bytes_limit] if option_response.first_bytes_limit else b""
        last_bytes = data[-option_response.last_bytes_limit :] if option_response.last_bytes_limit else b""

        init = file_upload_init_pb2.FileUploadInit()
        init.first_bytes = first_bytes
        init.last_bytes = last_bytes
        init.size = len(data)
        init.file_hash = hashlib.sha256(data).digest()
        init.file_name = file_name
        init_raw = await self._post_action(_FILE_UPLOAD_INIT_ACTION_ID, init.SerializeToString())
        init_response = file_upload_init_pb2.FileUploadInitResponse()
        try:
            init_response.ParseFromString(init_raw)
        except DecodeError:
            raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", init_raw) from None

        token = init_response.token
        if not token:
            raise IgapAPIError("iGap file upload: FileUploadInit returned no token")

        offset = init_response.offset
        limit = init_response.limit or _FALLBACK_CHUNK_SIZE
        size = len(data)
        chunk_count = 0
        while offset < size:
            chunk_count += 1
            if chunk_count > _MAX_UPLOAD_CHUNKS:
                raise IgapAPIError(f"iGap file upload: exceeded {_MAX_UPLOAD_CHUNKS} chunks without finishing")
            chunk = data[offset : offset + limit]
            upload = file_upload_pb2.FileUpload()
            upload.token = token
            upload.offset = offset
            upload.bytes = chunk
            upload_raw = await self._post_action(_FILE_UPLOAD_ACTION_ID, upload.SerializeToString())
            upload_response = file_upload_pb2.FileUploadResponse()
            try:
                upload_response.ParseFromString(upload_raw)
            except DecodeError:
                raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", upload_raw) from None
            next_offset = upload_response.next_offset or (offset + len(chunk))
            if next_offset <= offset:
                raise IgapAPIError("iGap file upload: server-reported offset did not advance")
            offset = next_offset
            limit = upload_response.next_limit or limit

        for _ in range(_MAX_STATUS_POLLS):
            status = file_upload_status_pb2.FileUploadStatus()
            status.token = token
            status_raw = await self._post_action(_FILE_UPLOAD_STATUS_ACTION_ID, status.SerializeToString())
            status_response = file_upload_status_pb2.FileUploadStatusResponse()
            try:
                status_response.ParseFromString(status_raw)
            except DecodeError:
                raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", status_raw) from None
            if status_response.status == file_upload_status_pb2.FileUploadStatusResponse.PROCESSED:
                return token
            if status_response.status == file_upload_status_pb2.FileUploadStatusResponse.CORRUPTED:
                raise IgapAPIError("iGap file upload: server reported the uploaded file as CORRUPTED")
            await asyncio.sleep(min((status_response.recheck_delay_ms or 1000) / 1000, 5))

        raise IgapAPIError(f"iGap file upload: status stayed unprocessed after {_MAX_STATUS_POLLS} polls")

    async def _send_channel_media(
        self, room_id: str, data: bytes, file_name: str, *, media_type: int, media_text_type: int,
        caption: str = "", text_signs: list[TextSignSpan] | None = None,
    ) -> dict[str, Any]:
        try:
            numeric_room_id = int(room_id)
        except (TypeError, ValueError):
            raise IgapAPIError(f"room_id باید یک عدد باشد، نه {room_id!r}") from None

        token = await self._upload_file(data, file_name)

        message = csm_pb2.ChannelSendMessage()
        message.message_type = media_text_type if caption else media_type
        message.room_id = numeric_room_id
        message.attachment = token
        if caption:
            message.message = caption
            for span in text_signs or []:
                enum_value = _SIGN_TYPE_ENUM.get(span.type)
                if enum_value is None:
                    continue
                sign = message.text_signs.text_sign.add()
                sign.type = enum_value
                sign.start_index = span.start_index
                sign.end_index = span.end_index
                if span.link:
                    sign.link = span.link

        raw_response = await self._post_action(_CHANNEL_SEND_MESSAGE_ACTION_ID, message.SerializeToString())
        response = csm_pb2.ChannelSendMessageResponse()
        try:
            response.ParseFromString(raw_response)
        except DecodeError:
            raise IgapTransportError(f"{self._base}{_SEND_MESSAGE_PATH}", 200, "application/octet-stream", raw_response) from None
        return {"room_id": response.room_id, "message_id": response.room_message.message_id}

    async def send_channel_photo(
        self, room_id: str, data: bytes, file_name: str, *, caption: str = "", text_signs: list[TextSignSpan] | None = None,
    ) -> dict[str, Any]:
        return await self._send_channel_media(
            room_id, data, file_name, media_type=global_pb2.IMAGE, media_text_type=global_pb2.IMAGE_TEXT,
            caption=caption, text_signs=text_signs,
        )

    async def send_channel_video(
        self, room_id: str, data: bytes, file_name: str, *, caption: str = "", text_signs: list[TextSignSpan] | None = None,
    ) -> dict[str, Any]:
        return await self._send_channel_media(
            room_id, data, file_name, media_type=global_pb2.VIDEO, media_text_type=global_pb2.VIDEO_TEXT,
            caption=caption, text_signs=text_signs,
        )
