"""Client for Transfer Protocol v1 — the HTTP API every standalone transfer
bot (domestic-messenger-transfer-bot, whatsapp-transfer-bot, …) serves.
The contract lives in those repos' `docs/TRANSFER_PROTOCOL.md`; this module
only speaks it and turns its error shape into `TransferError`.
"""

from __future__ import annotations

import asyncio
import ipaddress
import json
import socket
from dataclasses import dataclass
from urllib.parse import urlsplit

import aiohttp

API_PREFIX = "/api/v1"
TIMEOUT = aiohttp.ClientTimeout(total=20)
UPLOAD_TIMEOUT = aiohttp.ClientTimeout(total=180)


class TransferError(Exception):
    """`code` is the protocol's machine code (`invalid_pairing_code`,
    `unauthorized`, …) or `unreachable`/`bad_response` for transport
    problems; `retryable` says whether trying again later can help."""

    def __init__(self, code: str, message: str, *, status: int | None = None, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.status = status
        self.retryable = retryable


@dataclass(frozen=True)
class PairResult:
    client_id: str
    api_key: str
    webhook_secret: str
    service: str


def normalize_base_url(raw: str, *, allow_private: bool) -> str:
    """The transfer bot's address as the admin typed it → `scheme://host[:port]`
    (any path, query or trailing slash dropped). Raises ValueError with a
    machine reason: `scheme`, `host`, `credentials`, `private`."""
    value = raw.strip()
    if "://" not in value:
        value = "http://" + value
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https"):
        raise ValueError("scheme")
    if parts.username or parts.password:
        raise ValueError("credentials")
    if not parts.hostname:
        raise ValueError("host")
    try:
        port = parts.port
    except ValueError:
        raise ValueError("host") from None
    if not allow_private and _is_private_host(parts.hostname):
        raise ValueError("private")
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    return f"{parts.scheme}://{host}" + (f":{port}" if port else "")


def _is_private_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False  # unresolvable: the request itself will fail
    for info in infos:
        address = ipaddress.ip_address(info[4][0].split("%")[0])
        if address.is_private or address.is_loopback or address.is_link_local or address.is_reserved or address.is_multicast:
            return True
    return False


class TransferClient:
    def __init__(self, base_url: str, api_key: str | None = None):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    async def _request(self, method: str, path: str, *, json_body=None, data=None, headers=None, timeout=TIMEOUT):
        all_headers = dict(headers or {})
        if self.api_key:
            all_headers["Authorization"] = f"Bearer {self.api_key}"
        try:
            async with aiohttp.ClientSession(timeout=timeout) as http:
                async with http.request(method, f"{self.base_url}{API_PREFIX}{path}", json=json_body, data=data, headers=all_headers, allow_redirects=False) as resp:
                    raw = await resp.read()
                    status = resp.status
        except (aiohttp.ClientError, asyncio.TimeoutError) as exc:
            raise TransferError("unreachable", f"transfer bot unreachable: {type(exc).__name__}", retryable=True) from exc
        if status == 204:
            return None
        try:
            body = json.loads(raw) if raw else {}
        except ValueError:
            raise TransferError("bad_response", f"not a transfer bot (HTTP {status}, non-JSON body)", status=status, retryable=status >= 500) from None
        if status >= 400:
            error = body.get("error") if isinstance(body, dict) else None
            code = error.get("code", "error") if isinstance(error, dict) else "error"
            message = error.get("message", "") if isinstance(error, dict) else ""
            raise TransferError(code, str(message)[:300] or f"HTTP {status}", status=status, retryable=status >= 500 or status == 429)
        return body

    async def _object(self, method: str, path: str, **kwargs) -> dict:
        body = await self._request(method, path, **kwargs)
        if not isinstance(body, dict):
            raise TransferError("bad_response", "unexpected response shape")
        return body

    async def health(self) -> dict:
        return await self._object("GET", "/health")

    async def pair(self, code: str) -> PairResult:
        body = await self._object("POST", "/pair", json_body={"code": code.strip().upper()})
        try:
            return PairResult(client_id=str(body["client_id"]), api_key=body["api_key"], webhook_secret=body["webhook_secret"], service=str(body.get("service", "")))
        except (KeyError, TypeError):
            raise TransferError("bad_response", "pairing response is missing fields") from None

    async def capabilities(self) -> dict:
        return await self._object("GET", "/capabilities")

    async def list_destinations(self) -> list[dict]:
        body = await self._request("GET", "/destinations")
        if not isinstance(body, list):
            raise TransferError("bad_response", "unexpected response shape")
        return [d for d in body if isinstance(d, dict)]

    async def create_destination(self, messenger: str, name: str, chat_id: str) -> dict:
        return await self._object("POST", "/destinations", json_body={"messenger": messenger, "name": name, "chat_id": chat_id})

    async def delete_destination(self, destination_id: str) -> None:
        await self._request("DELETE", f"/destinations/{destination_id}")

    async def test_destination(self, destination_id: str) -> tuple[bool, str | None]:
        body = await self._object("POST", f"/destinations/{destination_id}/test")
        return bool(body.get("ok")), body.get("error")

    async def deliver(
        self, *, idempotency_key: str, destination_ids: list[str], content_type: str, text_html: str,
        file_bytes: bytes | None = None, file_name: str | None = None, client_ref: str | None = None,
    ) -> dict:
        meta = {"destination_ids": destination_ids, "content_type": content_type, "text_html": text_html, "file_name": file_name, "client_ref": client_ref}
        form = aiohttp.FormData()
        form.add_field("meta", json.dumps(meta, ensure_ascii=False), content_type="application/json")
        if file_bytes is not None:
            form.add_field("file", file_bytes, filename=file_name or "file", content_type="application/octet-stream")
        return await self._object("POST", "/deliveries", data=form, headers={"Idempotency-Key": idempotency_key}, timeout=UPLOAD_TIMEOUT)
