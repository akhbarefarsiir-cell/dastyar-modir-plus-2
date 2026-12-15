"""Async client for eitaayar.ir's bot API. Unlike Rubika/Bale, eitaayar
has no separate documented `{"status"/"ok": ...}` success envelope this
codebase could verify against (its public docs weren't reachable to
confirm the exact response shape) — so this client only treats the HTTP
transport itself as the failure signal (non-JSON body, or an HTTP error
status), and returns whatever JSON body comes back on a 2xx response
rather than guessing at a field name that might not exist.

One `sendFile` endpoint handles every content type (unlike Bale's
per-type methods) — `field_name` is always "file".

Text formatting: eitaayar's own markdown-like syntax (`**bold**`,
`__italic__`, `[text](url)`) is applied directly in the `text`/`caption`
string by `content/messenger_formatting.html_to_eitaa_markdown` before it
reaches this client — there's no `parse_mode` parameter here.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import aiohttp
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

logger = logging.getLogger("eitaa_client")

DEFAULT_API_BASE = "https://eitaayar.ir/api"


class EitaaTransportError(Exception):
    def __init__(self, url: str, http_status: int, content_type: str | None, body: str):
        self.url = url
        self.http_status = http_status
        self.content_type = content_type
        self.body = body
        snippet = body.strip()[:300] or "(empty response body)"
        super().__init__(
            f"Eitaa response was not usable. url={url} http_status={http_status} "
            f"content_type={content_type} body[:300]={snippet!r}"
        )


class EitaaClient:
    def __init__(
        self,
        token: str,
        api_base: str = DEFAULT_API_BASE,
        session: aiohttp.ClientSession | None = None,
        http_proxy: str | None = None,
    ):
        self._token = token
        self._base = f"{api_base.rstrip('/')}/{token}"
        self._session = session
        self._owns_session = session is None
        self._http_proxy = http_proxy

    async def __aenter__(self) -> "EitaaClient":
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
        if isinstance(exc, EitaaTransportError):
            return exc.http_status >= 500
        return False

    @retry(
        reraise=True,
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=1, min=1, max=15),
        retry=retry_if_exception(_is_retryable),
    )
    async def _call(self, method: str, *, data: dict[str, Any], files: dict[str, tuple[str, Any]] | None = None) -> dict[str, Any]:
        assert self._session is not None, "use `async with EitaaClient(...)`"
        url = f"{self._base}/{method}"

        form: aiohttp.FormData | None = None
        payload: dict[str, Any] | None = None
        if files:
            form = aiohttp.FormData()
            for key, value in data.items():
                if value is not None:
                    form.add_field(key, str(value))
            for field_name, (filename, stream) in files.items():
                form.add_field(field_name, stream, filename=filename)
        else:
            payload = data

        timeout = aiohttp.ClientTimeout(total=30 if files is None else 300)
        post_kwargs: dict[str, Any] = {"timeout": timeout, "proxy": self._http_proxy}
        if form is not None:
            post_kwargs["data"] = form
        else:
            post_kwargs["data"] = payload
        async with self._session.post(url, **post_kwargs) as resp:
            raw = await resp.text()
            http_status = resp.status
            content_type = resp.headers.get("Content-Type")

        safe_url = url.replace(self._token, "<token>")
        if http_status >= 400:
            raise EitaaTransportError(safe_url, http_status, content_type, raw)
        try:
            body = json.loads(raw)
        except ValueError:
            raise EitaaTransportError(safe_url, http_status, content_type, raw) from None
        if not isinstance(body, dict):
            raise EitaaTransportError(safe_url, http_status, content_type, raw)
        return body

    async def send_message(self, chat_id: str, text: str) -> dict[str, Any]:
        return await self._call("sendMessage", data={"chat_id": chat_id, "text": text})

    async def send_file_stream(self, chat_id: str, stream: aiohttp.StreamReader | Any, filename: str, *, caption: str = "") -> dict[str, Any]:
        return await self._call("sendFile", data={"chat_id": chat_id, "caption": caption}, files={"file": (filename, stream)})
