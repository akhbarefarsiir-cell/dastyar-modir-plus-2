"""Async client for the Rubika Bot API (v3). Ported from Bot A's
`telegram_rubika_bridge/src/rubika_client.py` with no behavioural change —
it was already parameterized per token/base-url/proxy, so it needed zero
changes to become multi-tenant: each `RubikaDestination` row simply
constructs its own `RubikaClient` instance.

Response envelope per the official docs: `{status, data, dev_message}`
where `status` is one of OK / INVALID_ACCESS / SERVER_ERROR /
INVALID_INPUT / INVALID_TOKEN.

Text formatting: unlike Bale/Soroush Plus (Telegram-Bot-API-compatible,
plain `parse_mode=HTML`), Rubika represents bold/italic/etc. as a
separate `metadata.meta_data_parts` span list over plain `text` —
confirmed straight from the official docs, rubika.ir/botapi/models (see
`text_metadata.py`'s own module docstring for the exact fields and the
UTF-16-offset detail). `sendMessage` accepts `metadata`; `sendFile`
(captions on media) does not — that page never lists it as a `sendFile`
parameter, so a media caption is always sent as plain text, formatting
tags stripped, same "degrade instead of guessing" stance used everywhere
else in this codebase for an unconfirmed capability.
"""

from __future__ import annotations

import io
import json
import logging
from typing import Any

import aiohttp
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from dastyar.modules.telegram_rubika.text_metadata import MetadataSpan

logger = logging.getLogger("rubika_client")


class RubikaTransportError(Exception):
    """The server returned something that wasn't JSON at all (an HTML error
    page, an empty body, a captive-portal page, or a wrong base URL). The
    raw body is kept because it's the only real clue for diagnosing why.
    """

    def __init__(self, url: str, http_status: int, content_type: str | None, body: str):
        self.url = url
        self.http_status = http_status
        self.content_type = content_type
        self.body = body
        snippet = body.strip()[:300] or "(empty response body)"
        super().__init__(
            f"Rubika response was not JSON. url={url} http_status={http_status} "
            f"content_type={content_type} body[:300]={snippet!r}"
        )


class RubikaAPIError(Exception):
    def __init__(self, status: str, dev_message: str | None):
        self.status = status
        self.dev_message = dev_message
        super().__init__(f"Rubika API error: {status} - {dev_message}")


class RubikaClient:
    def __init__(
        self,
        token: str,
        api_base: str,
        session: aiohttp.ClientSession | None = None,
        http_proxy: str | None = None,
    ):
        """`http_proxy` is only for http/https proxies (passed per-request).
        For a socks5 proxy, build `session` yourself with
        `aiohttp_socks.ProxyConnector` instead and leave this None.
        """
        self._token = token
        self._base = f"{api_base.rstrip('/')}/{token}"
        self._session = session
        self._owns_session = session is None
        self._http_proxy = http_proxy

    async def __aenter__(self) -> "RubikaClient":
        if self._session is None:
            self._session = aiohttp.ClientSession()
        return self

    async def __aexit__(self, *exc):
        if self._owns_session and self._session:
            await self._session.close()

    @staticmethod
    def _is_retryable(exc: BaseException) -> bool:
        """Only retry transient failures: network errors and SERVER_ERROR.
        INVALID_TOKEN/INVALID_INPUT/INVALID_ACCESS are permanent — retrying
        them just burns time (up to 4 attempts, tens of seconds) before the
        caller gets to decide.
        """
        if isinstance(exc, aiohttp.ClientError):
            return True
        if isinstance(exc, RubikaAPIError):
            return exc.status == "SERVER_ERROR"
        if isinstance(exc, RubikaTransportError):
            return exc.http_status >= 500
        return False

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1, min=1, max=15),
        retry=retry_if_exception(_is_retryable),
    )
    async def _call(self, method: str, payload: dict[str, Any]) -> dict[str, Any]:
        assert self._session is not None, "use `async with RubikaClient(...)`"
        url = f"{self._base}/{method}"
        async with self._session.post(
            url, json=payload, timeout=aiohttp.ClientTimeout(total=30), proxy=self._http_proxy
        ) as resp:
            raw = await resp.text()
            http_status = resp.status
            content_type = resp.headers.get("Content-Type")

        try:
            body = json.loads(raw)
        except ValueError:
            safe_url = url.replace(self._token, "<token>")
            raise RubikaTransportError(safe_url, http_status, content_type, raw) from None

        if not isinstance(body, dict):
            safe_url = url.replace(self._token, "<token>")
            raise RubikaTransportError(safe_url, http_status, content_type, raw)

        status = body.get("status")
        if status != "OK":
            logger.warning("Rubika API returned error: %s method=%s payload=%s", body, method, payload)
            raise RubikaAPIError(status, body.get("dev_message"))
        return body.get("data", {})

    # ---------------- basic methods ----------------

    async def get_me(self) -> dict[str, Any]:
        return await self._call("getMe", {})

    async def send_message(
        self,
        chat_id: str,
        text: str,
        *,
        reply_to_message_id: str | None = None,
        disable_notification: bool = False,
        metadata: list[MetadataSpan] | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
            "disable_notification": disable_notification,
        }
        if reply_to_message_id:
            payload["reply_to_message_id"] = reply_to_message_id
        if metadata:
            payload["metadata"] = {
                "meta_data_parts": [
                    {"type": span.type, "from_index": span.from_index, "length": span.length, **({"link_url": span.link_url} if span.link_url else {})}
                    for span in metadata
                ]
            }
        return await self._call("sendMessage", payload)

    async def forward_message(self, from_chat_id: str, message_id: str, to_chat_id: str) -> dict[str, Any]:
        return await self._call(
            "forwardMessage",
            {"from_chat_id": from_chat_id, "message_id": message_id, "to_chat_id": to_chat_id},
        )

    async def edit_message_text(self, chat_id: str, message_id: str, text: str) -> dict[str, Any]:
        return await self._call("editMessageText", {"chat_id": chat_id, "message_id": message_id, "text": text})

    async def delete_message(self, chat_id: str, message_id: str) -> dict[str, Any]:
        return await self._call("deleteMessage", {"chat_id": chat_id, "message_id": message_id})

    async def get_updates(self, offset_id: str | None = None, limit: int = 20) -> dict[str, Any]:
        payload: dict[str, Any] = {"limit": limit}
        if offset_id:
            payload["offset_id"] = offset_id
        return await self._call("getUpdates", payload)

    async def update_bot_endpoints(self, url: str, endpoint_type: str = "ReceiveUpdate") -> dict[str, Any]:
        return await self._call("updateBotEndpoints", {"url": url, "type": endpoint_type})

    # ---------------- file sending ----------------

    async def request_send_file(self, file_type: str) -> str:
        """file_type is one of: File, Image, Voice, Video, Music, Gif"""
        data = await self._call("requestSendFile", {"type": file_type})
        return data["upload_url"]

    async def upload_file(self, upload_url: str, file_bytes: bytes, filename: str) -> str:
        assert self._session is not None
        form = aiohttp.FormData()
        form.add_field("file", file_bytes, filename=filename)
        async with self._session.post(
            upload_url, data=form, timeout=aiohttp.ClientTimeout(total=60), proxy=self._http_proxy
        ) as resp:
            body = await resp.json(content_type=None)
        if body.get("status") != "OK":
            raise RubikaAPIError(body.get("status"), body.get("dev_message"))
        return body["data"]["file_id"]

    async def upload_file_stream(self, upload_url: str, stream: aiohttp.StreamReader | io.BytesIO, filename: str) -> str:
        """Like `upload_file`, but for a live download stream instead of
        bytes already sitting in memory — the multipart body is read
        (and sent) chunk by chunk as `stream` produces it, so the upload
        starts before the source download has finished instead of waiting
        for it. Not retried: a stream can only be consumed once, so a
        failed attempt can't be safely replayed the way byte-based
        `upload_file` can.
        """
        assert self._session is not None
        form = aiohttp.FormData()
        form.add_field("file", stream, filename=filename)
        async with self._session.post(
            upload_url, data=form, timeout=aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=60), proxy=self._http_proxy
        ) as resp:
            body = await resp.json(content_type=None)
        if body.get("status") != "OK":
            raise RubikaAPIError(body.get("status"), body.get("dev_message"))
        return body["data"]["file_id"]

    async def send_file_stream(
        self, chat_id: str, file_type: str, stream: aiohttp.StreamReader | io.BytesIO, filename: str, caption: str | None = None
    ) -> dict[str, Any]:
        upload_url = await self.request_send_file(file_type)
        file_id = await self.upload_file_stream(upload_url, stream, filename)
        return await self.send_file(chat_id, file_id, text=caption)

    async def send_file(self, chat_id: str, file_id: str, text: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"chat_id": chat_id, "file_id": file_id}
        if text:
            payload["text"] = text
        return await self._call("sendFile", payload)

    async def get_file(self, file_id: str) -> str:
        data = await self._call("getFile", {"file_id": file_id})
        return data["download_url"]

    async def download_bytes(self, url: str) -> bytes:
        assert self._session is not None
        async with self._session.get(
            url, timeout=aiohttp.ClientTimeout(total=60), proxy=self._http_proxy
        ) as resp:
            return await resp.read()

    async def send_file_bytes(
        self, chat_id: str, file_type: str, file_bytes: bytes, filename: str, caption: str | None = None
    ) -> dict[str, Any]:
        upload_url = await self.request_send_file(file_type)
        file_id = await self.upload_file(upload_url, file_bytes, filename)
        return await self.send_file(chat_id, file_id, text=caption)
