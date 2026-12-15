"""Async client for Soroush Plus's (سروش پلاس) real Bot API.

soroushplus.com/p/documents itself returned HTTP 503 (unreachable) on
every attempt while building this — but the actively-maintained
`aiosplus` SDK (https://github.com/aminmadaniofficial/aiosplus, a typed,
async, Pydantic-v2 framework built against this same API) confirms the
real shape, verified from its own source
(`aiosplus/client/session.py`, `aiosplus/bot/bot.py`, `aiosplus/enums.py`):

  - base URL: `https://api.splus.ir/bot{token}/{method}` — same
    `/bot<TOKEN>/<method>` path convention as Telegram/Bale, NOT the
    `{base}/{token}/{method}` shape an older third-party gist showed
    (that was evidently an outdated/alternate endpoint).
  - response envelope: `{"ok": true, "result": {...}}` on success,
    `{"ok": false, "description": str, "error_code": int}` on error —
    identical to Telegram's own Bot API and to `bale_client.py`.
  - `ParseMode` enum includes `HTML`, `Markdown`, `MarkdownV2` — so, like
    Bale, this accepts the same Telegram-style HTML this codebase already
    publishes with (`parse_mode="HTML"`), preserving bold/italic/links
    through the relay instead of flattening to plain text.
  - `sendPhoto`/`sendVideo`/`sendDocument` exist alongside `sendMessage`,
    each taking `chat_id` + `caption` + `parse_mode`, with the file itself
    as a multipart field — same shape `bale_client.py` already uses, so
    this client mirrors it directly (method name + form field name per
    content type).
"""

from __future__ import annotations

import json
import logging
from typing import Any

import aiohttp
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

logger = logging.getLogger("soroush_client")

DEFAULT_API_BASE = "https://api.splus.ir"

# ContentType.value -> (Soroush Plus method, multipart field name) — same
# convention as bale_client.py's METHOD_BY_CONTENT_TYPE.
METHOD_BY_CONTENT_TYPE = {
    "PHOTO": ("sendPhoto", "photo"),
    "VIDEO": ("sendVideo", "video"),
    "FILE": ("sendDocument", "document"),
    "VOICE": ("sendVoice", "voice"),
}


class SoroushTransportError(Exception):
    """The server returned something that wasn't JSON at all (an HTML
    error page, an empty body, a wrong base URL) — same shape as
    `BaleTransportError`, the raw body kept for diagnostics.
    """

    def __init__(self, url: str, http_status: int, content_type: str | None, body: str):
        self.url = url
        self.http_status = http_status
        self.content_type = content_type
        self.body = body
        snippet = body.strip()[:300] or "(empty response body)"
        super().__init__(
            f"Soroush Plus response was not JSON. url={url} http_status={http_status} "
            f"content_type={content_type} body[:300]={snippet!r}"
        )


class SoroushAPIError(Exception):
    def __init__(self, description: str | None, error_code: int | None = None):
        self.description = description
        self.error_code = error_code
        super().__init__(f"Soroush Plus API error: {error_code} - {description}")


class SoroushClient:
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

    async def __aenter__(self) -> "SoroushClient":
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
        if isinstance(exc, SoroushTransportError):
            return exc.http_status >= 500
        return False

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1, min=1, max=15),
        retry=retry_if_exception(_is_retryable),
    )
    async def _call(self, method: str, *, json_payload: dict[str, Any] | None = None, form: aiohttp.FormData | None = None) -> dict[str, Any]:
        assert self._session is not None, "use `async with SoroushClient(...)`"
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

        safe_url = url.replace(self._token, "<token>")
        try:
            body = json.loads(raw)
        except ValueError:
            raise SoroushTransportError(safe_url, http_status, content_type, raw) from None
        if not isinstance(body, dict):
            raise SoroushTransportError(safe_url, http_status, content_type, raw)

        if not body.get("ok"):
            logger.warning("Soroush Plus API returned error: %s method=%s", body, method)
            raise SoroushAPIError(body.get("description"), body.get("error_code"))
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
