"""Thin, framework-independent wrapper around the Telegram Bot HTTP API.

Kept separate from `dastyar/bot/` (which owns the aiogram Dispatcher) so
services like `force_subscription_service` can check chat membership
without importing the bot framework — the same pattern Bot A used for its
`rubika_client.py` (a plain HTTP client next to, not inside, the bot layer).
"""

import asyncio
import io
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import aiohttp
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from dastyar.config import get_settings

logger = logging.getLogger(__name__)


class TelegramAPIError(Exception):
    pass


def _proxy() -> str | None:
    """See `Settings.telegram_proxy_url` — this module talks to
    api.telegram.org directly with aiohttp (not via aiogram's `Bot`), so it
    needs its own proxy wiring to be reachable wherever Telegram is
    blocked/filtered at the network level."""
    return get_settings().telegram_proxy_url or None


def _api_base() -> str:
    """See `Settings.telegram_api_base_url` — this module talks to the
    Bot API directly with aiohttp (not via aiogram's `Bot`), so it needs
    its own copy of the base URL to also point at a Local Bot API Server
    when one is configured."""
    return get_settings().telegram_api_base_url.rstrip("/")


def _local_file_path(file_path: str) -> str | None:
    """See `Settings.telegram_local_files_dir` — translates a Local Bot
    API Server's own filesystem path (what --local mode's `getFile`
    returns) into wherever that same directory is actually reachable
    from this process. Returns None (meaning: fetch over HTTP as usual)
    unless `telegram_local_files_dir` is configured and `file_path`
    actually falls under the configured container directory.
    """
    settings = get_settings()
    local_dir = settings.telegram_local_files_dir
    if not local_dir:
        return None
    container_dir = settings.telegram_local_files_container_dir.rstrip("/")
    prefix = container_dir + "/"
    if not file_path.startswith(prefix):
        return None
    relative_parts = file_path[len(prefix):].split("/")
    return os.path.join(local_dir, *relative_parts)


def _read_file_bytes(path: str) -> bytes:
    try:
        with open(path, "rb") as f:
            return f.read()
    except OSError as exc:
        raise TelegramAPIError(f"local file read failed for {path!r}: {exc}") from None


_session: aiohttp.ClientSession | None = None


async def _get_session() -> aiohttp.ClientSession:
    """One shared, kept-alive `aiohttp.ClientSession` for every call this
    module makes, instead of opening (and TLS-handshaking) a brand new
    connection per call. That per-call setup cost is easy to miss on a
    fast, low-latency network — but this module is very often reached
    through a VPN/proxy (Telegram itself is blocked on many networks), and
    each extra round trip a slow tunnel adds is real, additive latency on
    top of whatever the raw transfer bandwidth allows.
    """
    global _session
    if _session is None or _session.closed:
        _session = aiohttp.ClientSession()
    return _session


@retry(
    reraise=True,
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=10),
    retry=retry_if_exception_type((aiohttp.ClientError,)),
)
async def _call(method: str, params: dict) -> dict:
    token = get_settings().telegram_bot_token
    url = f"{_api_base()}/bot{token}/{method}"
    session = await _get_session()
    async with session.post(
        url, json=params, timeout=aiohttp.ClientTimeout(total=15), proxy=_proxy()
    ) as resp:
        data = await resp.json()
    if not data.get("ok"):
        raise TelegramAPIError(f"{method} failed: {data.get('description')}")
    return data["result"]


async def get_chat_member(chat_id: str, user_id: int) -> dict:
    """Real membership check (section 15) — never trust a bare button click.
    Returns the raw Telegram `ChatMember` object; caller maps `status` to
    `MembershipVerificationStatus`.
    """
    return await _call("getChatMember", {"chat_id": chat_id, "user_id": user_id})


async def get_chat(chat_id: str) -> dict:
    return await _call("getChat", {"chat_id": chat_id})


async def export_chat_invite_link(chat_id: str) -> str:
    return await _call("exportChatInviteLink", {"chat_id": chat_id})


def get_bot_id() -> int:
    """The bot's own numeric Telegram id is the segment before the `:` in
    its token — no API call needed to know who "we" are.
    """
    token = get_settings().telegram_bot_token
    return int(token.split(":", 1)[0])


_ADMIN_CHAT_MEMBER_STATUSES = {"administrator", "creator"}


async def bot_is_chat_admin(chat_id: str) -> bool:
    """Used before a Workspace is allowed to register a Channel (section
    41): a channel this bot cannot actually post into is useless to add,
    and silently accepting it just defers the failure to the first publish
    attempt. Any lookup failure (bot not even a member, wrong id, chat
    does not exist) is treated the same as "not admin".
    """
    try:
        member = await get_chat_member(chat_id, get_bot_id())
    except TelegramAPIError:
        return False
    return member.get("status") in _ADMIN_CHAT_MEMBER_STATUSES


async def send_message(chat_id: int | str, text: str, reply_markup: dict | None = None, parse_mode: str = "HTML") -> dict:
    params = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode}
    if reply_markup is not None:
        params["reply_markup"] = reply_markup
    return await _call("sendMessage", params)


async def send_photo(chat_id: int | str, file_id: str, caption: str = "", parse_mode: str = "HTML") -> dict:
    """`file_id` is a Telegram file reference (e.g. from a message the bot
    already received) — Telegram resolves it server-side, no re-upload
    needed. Used by the Publishing worker so PHOTO content actually
    publishes as a photo instead of losing the media and sending the
    caption as plain text.
    """
    return await _call("sendPhoto", {"chat_id": chat_id, "photo": file_id, "caption": caption, "parse_mode": parse_mode})


async def send_video(chat_id: int | str, file_id: str, caption: str = "", parse_mode: str = "HTML") -> dict:
    return await _call("sendVideo", {"chat_id": chat_id, "video": file_id, "caption": caption, "parse_mode": parse_mode})


async def send_document(chat_id: int | str, file_id: str, caption: str = "", parse_mode: str = "HTML") -> dict:
    return await _call("sendDocument", {"chat_id": chat_id, "document": file_id, "caption": caption, "parse_mode": parse_mode})


async def send_voice(chat_id: int | str, file_id: str, caption: str = "", parse_mode: str = "HTML") -> dict:
    return await _call("sendVoice", {"chat_id": chat_id, "voice": file_id, "caption": caption, "parse_mode": parse_mode})


async def set_webhook(url: str, secret_token: str) -> dict:
    return await _call("setWebhook", {"url": url, "secret_token": secret_token})


async def delete_message(chat_id: int | str, message_id: int) -> None:
    """Used by the "🎬 محتوای اینستاگرامی" 24-hour cleanup cron
    (`workers/tasks.py::cleanup_generated_content_previews`) to remove a
    generated preview once its retention window is up — never raises: the
    message may already be gone (the user deleted it, or Telegram's own
    48-hour delete-by-bot window already lapsed), which is exactly the
    outcome this call wants anyway.
    """
    try:
        await _call("deleteMessage", {"chat_id": chat_id, "message_id": message_id})
    except TelegramAPIError:
        pass


async def edit_message_text(chat_id: int | str, message_id: int, text: str, parse_mode: str = "HTML") -> dict:
    """Used to edit a previously-published TEXT-content message from
    "📊 گزارش‌ها → آخرین پیام‌های منتشرشده". Raises `TelegramAPIError` on
    failure (e.g. the post is gone, or unchanged text) so the handler can
    tell the user the edit didn't take — unlike `delete_message`, nobody
    here wants that failure swallowed silently.
    """
    return await _call("editMessageText", {"chat_id": chat_id, "message_id": message_id, "text": text, "parse_mode": parse_mode})


async def edit_message_caption(chat_id: int | str, message_id: int, caption: str, parse_mode: str = "HTML") -> dict:
    """Same as `edit_message_text` but for a photo/video/file/voice
    message's caption — Telegram has no single "edit either" call, only
    these two separate ones depending on whether the message carries media.
    """
    return await _call("editMessageCaption", {"chat_id": chat_id, "message_id": message_id, "caption": caption, "parse_mode": parse_mode})


async def delete_channel_message(chat_id: int | str, message_id: int) -> None:
    """Raising counterpart of `delete_message`: used for the user-initiated
    "🗑 حذف" flow on a published post, where the handler needs to know
    whether the delete actually succeeded (to report an accurate
    success/failure count on a bulk delete) rather than the silent
    best-effort behavior the unattended 24h-cleanup cron wants.
    """
    await _call("deleteMessage", {"chat_id": chat_id, "message_id": message_id})


async def download_file_bytes(file_id: str) -> bytes:
    """Resolves a `file_id` to Telegram's CDN path via `getFile`, then
    downloads the actual bytes — needed for anything that has to look at
    or transform a file server-side (e.g. `watermark_service`), as opposed
    to `send_*(file_id, ...)` which just hands the reference back to
    Telegram without ever touching the bytes.
    """
    result = await _call("getFile", {"file_id": file_id})
    file_path = result["file_path"]

    local_path = _local_file_path(file_path)
    if local_path is not None:
        return await asyncio.to_thread(_read_file_bytes, local_path)

    token = get_settings().telegram_bot_token
    url = f"{_api_base()}/file/bot{token}/{file_path}"
    session = await _get_session()
    async with session.get(url, timeout=aiohttp.ClientTimeout(total=30), proxy=_proxy()) as resp:
        if resp.status != 200:
            raise TelegramAPIError(f"file download failed: HTTP {resp.status}")
        return await resp.read()


@asynccontextmanager
async def open_file_stream(file_id: str) -> AsyncIterator[aiohttp.StreamReader | io.BytesIO]:
    """Like `download_file_bytes`, but yields the live response stream
    instead of buffering the whole file into memory first — lets a caller
    (the Rubika relay) pipe it straight into an upload request so download
    and upload overlap instead of running download-then-upload, and a
    large video never sits fully in RAM. The HTTP connection stays open
    for the whole `async with` block, so consume `stream` (or hand it to
    another request) before the block exits.

    `sock_read` (not `total`) bounds the timeout: a slow-but-steady
    transfer keeps going, only a connection that goes silent for a full
    minute is treated as dead — the old flat 30s `total` timeout could
    hard-fail a large video on an otherwise fine slow connection.

    When `Settings.telegram_local_files_dir` resolves the file to a local
    path (see `_local_file_path`), this reads it from disk instead —
    a Local Bot API Server in --local mode stops serving files over HTTP
    at all (confirmed: its `/file/...` endpoint 404s on the local path it
    hands back from `getFile`), so there's no HTTP fallback to overlap
    with here; a local disk read is fast enough that buffering it whole
    doesn't cost what buffering a slow network download would.
    """
    result = await _call("getFile", {"file_id": file_id})
    file_path = result["file_path"]

    local_path = _local_file_path(file_path)
    if local_path is not None:
        data = await asyncio.to_thread(_read_file_bytes, local_path)
        yield io.BytesIO(data)
        return

    token = get_settings().telegram_bot_token
    url = f"{_api_base()}/file/bot{token}/{file_path}"
    session = await _get_session()
    async with session.get(
        url, timeout=aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=60), proxy=_proxy()
    ) as resp:
        if resp.status != 200:
            raise TelegramAPIError(f"file download failed: HTTP {resp.status}")
        yield resp.content


async def send_photo_bytes(chat_id: int | str, file_bytes: bytes, *, filename: str = "photo.jpg", caption: str = "", parse_mode: str = "HTML") -> dict:
    """Like `send_photo`, but for image bytes generated locally (e.g. after
    watermarking) that have no Telegram `file_id` of their own yet — this
    uploads them directly via multipart instead of the JSON body `_call`
    uses for everything else.
    """
    token = get_settings().telegram_bot_token
    url = f"{_api_base()}/bot{token}/sendPhoto"
    form = aiohttp.FormData()
    form.add_field("chat_id", str(chat_id))
    form.add_field("caption", caption)
    form.add_field("parse_mode", parse_mode)
    form.add_field("photo", file_bytes, filename=filename, content_type="image/jpeg")
    session = await _get_session()
    async with session.post(url, data=form, timeout=aiohttp.ClientTimeout(total=30), proxy=_proxy()) as resp:
        data = await resp.json()
    if not data.get("ok"):
        raise TelegramAPIError(f"sendPhoto (upload) failed: {data.get('description')}")
    return data["result"]
