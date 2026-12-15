"""Async client for the Bale (بله) Bot API. tapi.bale.ir mirrors the
Telegram Bot HTTP API almost exactly — same `{"ok": bool, "result"/
"description"}` envelope, same method names (`sendMessage`, `sendPhoto`,
`sendVideo`, `sendDocument`, `sendAudio`, `sendVoice`) — so unlike
Rubika's own different envelope, this client's shape mirrors
`dastyar/integrations/telegram_api.py` instead of `rubika_client.py`.

`parse_mode="HTML"` on every send matches how this codebase already
publishes to Telegram itself (`telegram_api.py`): the caption text handed
to this client is expected to already be Telegram-style HTML (produced by
aiogram's `Message.html_text`), which Bale accepts as-is since its API is
Bot-API-compatible — no conversion needed, unlike Eitaa (see
`telegram_eitaa/eitaa_client.py`).
"""

from __future__ import annotations

import json
import logging
from typing import Any

import aiohttp
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

logger = logging.getLogger("bale_client")

DEFAULT_API_BASE = "https://tapi.bale.ir"

# ContentType.value -> (Bale method, multipart field name)
METHOD_BY_CONTENT_TYPE = {
    "PHOTO": ("sendPhoto", "photo"),
    "VIDEO": ("sendVideo", "video"),
    "FILE": ("sendDocument", "document"),
    "VOICE": ("sendVoice", "voice"),
}


class BaleTransportError(Exception):
    """The server returned something that wasn't JSON at all (an HTML
    error page, an empty body, a wrong base URL) — same shape as
    `RubikaTransportError`, the raw body kept for diagnostics.
    """

    def __init__(self, url: str, http_status: int, content_type: str | None, body: str):
        self.url = url
        self.http_status = http_status
        self.content_type = content_type
        self.body = body
        snippet = body.strip()[:300] or "(empty response body)"
        super().__init__(
            f"Bale response was not JSON. url={url} http_status={http_status} "
            f"content_type={content_type} body[:300]={snippet!r}"
        )


class BaleAPIError(Exception):
    def __init__(self, description: str | None, error_code: int | None = None):
        self.description = description
        self.error_code = error_code
        super().__init__(f"Bale API error: {error_code} - {description}")


class BaleClient:
    def __init__(
        self,
        token: str,
        api_base: str = DEFAULT_API_BASE,
        session: aiohttp.ClientSession | None = None,
        http_proxy: str | None = None,
    ):
        self._token = token
        self._base = f"{api_base.rstrip('/')}/bot{token}"
        self._session = session
        self._owns_session = session is None
        self._http_proxy = http_proxy

    async def __aenter__(self) -> "BaleClient":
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
        if isinstance(exc, BaleTransportError):
            return exc.http_status >= 500
        return False

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1, min=1, max=15),
        retry=retry_if_exception(_is_retryable),
    )
    async def _call(self, method: str, *, json_payload: dict[str, Any] | None = None, form: aiohttp.FormData | None = None) -> dict[str, Any]:
        assert self._session is not None, "use `async with BaleClient(...)`"
        url = f"{self._base}/{method}"
        timeout = aiohttp.ClientTimeout(total=30 if form is None else 300)
        post_kwargs: dict[str, Any] = {"timeout": timeout, "proxy": self._http_proxy}
        if form is not None:
            post_kwargs["data"] = form
        else:
            post_kwargs["json"] = json_payload
        async with self._session.post(url, **post_kwargs) as resp:
            raw = await resp.text()
            http_status = resp.status
            content_type = resp.headers.get("Content-Type")

        try:
            body = json.loads(raw)
        except ValueError:
            safe_url = url.replace(self._token, "<token>")
            raise BaleTransportError(safe_url, http_status, content_type, raw) from None

        if not isinstance(body, dict):
            safe_url = url.replace(self._token, "<token>")
            raise BaleTransportError(safe_url, http_status, content_type, raw)

        if not body.get("ok"):
            logger.warning("Bale API returned error: %s method=%s", body, method)
            raise BaleAPIError(body.get("description"), body.get("error_code"))
        return body.get("result", {})

    async def send_message(self, chat_id: str, text: str, *, parse_mode: str = "HTML") -> dict[str, Any]:
        return await self._call("sendMessage", json_payload={"chat_id": chat_id, "text": text, "parse_mode": parse_mode})

    async def send_file_stream(
        self,
        chat_id: str,
        content_type: str,
        stream: aiohttp.StreamReader | Any,
        filename: str,
        *,
        caption: str = "",
        parse_mode: str = "HTML",
    ) -> dict[str, Any]:
        method, field_name = METHOD_BY_CONTENT_TYPE[content_type]
        form = aiohttp.FormData()
        form.add_field("chat_id", str(chat_id))
        if caption:
            form.add_field("caption", caption)
            form.add_field("parse_mode", parse_mode)
        form.add_field(field_name, stream, filename=filename)
        return await self._call(method, form=form)
