"""Transfer Protocol v1 client side: pairing with a standalone transfer bot,
linking a Channel to destinations on it from the bot UI, and handing every
published post to it — against a fake transfer bot that speaks the same
HTTP contract (`docs/TRANSFER_PROTOCOL.md` in the transfer-bot repos).
"""

import json
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from aiohttp import web
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser
from sqlalchemy import select

import dastyar.queue.client as queue_client
import dastyar.services.transfer_service as transfer_service_module
import dastyar.workers.tasks as worker_tasks
from dastyar.bot.handlers import transfer_bots
from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import resolve_tenant_context
from dastyar.integrations.transfer_client import TransferClient, TransferError, normalize_base_url
from dastyar.models.enums import ContentType, JobStatus
from dastyar.models.transfer import ChannelTransferLink, TransferConnection
from dastyar.services import publishing_service, subscription_service, template_service, transfer_service, workspace_service
from tests.conftest import make_workspace_with_owner

API_KEY = "tb_1a2b3c4d_secretpart"
CODE = "ABCD-EFGH-JKLM"


@pytest_asyncio.fixture
async def fake_bot():
    state = {
        "deliveries": [], "destinations": [{"id": "d-bale", "messenger": "bale", "name": "کانال بله", "chat_id": "1", "enabled": True}],
        "fail_deliveries": None, "test_ok": True,
    }

    def authed(request):
        if request.headers.get("Authorization") != f"Bearer {API_KEY}":
            raise web.HTTPUnauthorized(text=json.dumps({"error": {"code": "unauthorized", "message": "no"}}), content_type="application/json")

    async def pair(request):
        body = await request.json()
        if body.get("code") != CODE:
            return web.json_response({"error": {"code": "invalid_pairing_code", "message": "bad"}}, status=400)
        return web.json_response({"client_id": "c1", "api_key": API_KEY, "webhook_secret": "tb_whsecret", "service": "domestic-messenger-transfer", "protocol_version": "1"}, status=201)

    async def capabilities(request):
        authed(request)
        return web.json_response({"service": "domestic-messenger-transfer", "messengers": [
            {"key": "bale", "title": "بله", "configured": True, "chat_id_hint": "<code>@channel</code>"},
            {"key": "eitaa", "title": "ایتا", "configured": False, "chat_id_hint": ""},
        ]})

    async def list_destinations(request):
        authed(request)
        return web.json_response(state["destinations"])

    async def create_destination(request):
        authed(request)
        body = await request.json()
        if body["chat_id"] == "bad":
            return web.json_response({"error": {"code": "invalid_destination", "message": "شناسه نامعتبر"}}, status=422)
        destination = {"id": f"d-{len(state['destinations'])}", "enabled": True, **body}
        state["destinations"].append(destination)
        return web.json_response(destination, status=201)

    async def test_destination(request):
        authed(request)
        return web.json_response({"ok": True} if state["test_ok"] else {"ok": False, "error": "bot is not admin"})

    async def delete_destination(request):
        authed(request)
        state["destinations"] = [d for d in state["destinations"] if d["id"] != request.match_info["id"]]
        return web.Response(status=204)

    async def deliveries(request):
        authed(request)
        if state["fail_deliveries"]:
            status, code = state["fail_deliveries"]
            return web.json_response({"error": {"code": code, "message": "x"}}, status=status)
        form = await request.post()
        file_part = form.get("file")
        state["deliveries"].append({
            "key": request.headers.get("Idempotency-Key"), "meta": json.loads(form["meta"]),
            "file": file_part.file.read() if file_part is not None else None,
        })
        return web.json_response({"delivery_id": "x", "created": True}, status=202)

    app = web.Application()
    app.add_routes([
        web.post("/api/v1/pair", pair), web.get("/api/v1/capabilities", capabilities),
        web.get("/api/v1/destinations", list_destinations), web.post("/api/v1/destinations", create_destination),
        web.post("/api/v1/destinations/{id}/test", test_destination), web.delete("/api/v1/destinations/{id}", delete_destination),
        web.post("/api/v1/deliveries", deliveries),
    ])
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    state["url"] = f"http://127.0.0.1:{site._server.sockets[0].getsockname()[1]}"
    yield state
    await runner.cleanup()


async def _ctx(session, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    return workspace, owner, ctx


# ----------------------------------------------------------------- client

def test_normalize_base_url():
    assert normalize_base_url(" 127.0.0.1:8080/api/v1/ ", allow_private=True) == "http://127.0.0.1:8080"
    assert normalize_base_url("https://transfer.example.com/", allow_private=True) == "https://transfer.example.com"
    for raw, reason in [("ftp://x", "scheme"), ("http://u:p@x", "credentials"), ("http://", "host"), ("http://127.0.0.1:8080", "private")]:
        with pytest.raises(ValueError, match=reason):
            normalize_base_url(raw, allow_private=False)


@pytest.mark.asyncio
async def test_client_errors_are_mapped(fake_bot):
    with pytest.raises(TransferError) as exc:
        await TransferClient(fake_bot["url"]).pair("WRNG-CODE-XXXX")
    assert exc.value.code == "invalid_pairing_code" and not exc.value.retryable
    with pytest.raises(TransferError) as exc:
        await TransferClient(fake_bot["url"], "wrong").capabilities()
    assert exc.value.code == "unauthorized"
    with pytest.raises(TransferError) as exc:
        await TransferClient("http://127.0.0.1:9").capabilities()
    assert exc.value.code == "unreachable" and exc.value.retryable


# ---------------------------------------------------------------- service

@pytest.mark.asyncio
async def test_pairing_stores_the_key_encrypted_and_is_tenant_scoped(session, fake_bot):
    _, _, ctx = await _ctx(session, 9101)
    _, _, other = await _ctx(session, 9102)
    connection = await transfer_service.pair_connection(session, ctx, name="x", base_url=fake_bot["url"], code=CODE)
    assert connection.service_kind == "domestic-messenger-transfer"
    assert API_KEY not in connection.api_key_enc and "tb_whsecret" not in connection.webhook_secret_enc
    assert transfer_service.client_for(connection).api_key == API_KEY
    with pytest.raises(NotFound):
        await transfer_service.get_connection(session, other, connection.id)
    assert await transfer_service.list_connections(session, other) == []


@pytest.mark.asyncio
async def test_removing_a_connection_removes_its_channel_links(session, fake_bot):
    _, _, ctx = await _ctx(session, 9103)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    connection = await transfer_service.pair_connection(session, ctx, name="x", base_url=fake_bot["url"], code=CODE)
    await transfer_service.link_destination(session, ctx, channel_id=channel.id, connection_id=connection.id, destination=fake_bot["destinations"][0])
    again = await transfer_service.link_destination(session, ctx, channel_id=channel.id, connection_id=connection.id, destination=fake_bot["destinations"][0])
    assert len(await transfer_service.list_channel_links(session, ctx, channel.id)) == 1 and again.id
    await transfer_service.remove_connection(session, ctx, connection.id)
    assert (await session.execute(select(ChannelTransferLink))).scalars().all() == []


# ------------------------------------------------------------------ relay

def _mock_inline_publish(monkeypatch):
    async def no_pool():
        return None

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        return {"message_id": 1}

    async def fake_send_photo(chat_id, file_id, caption):
        return {"message_id": 2}

    monkeypatch.setattr(queue_client, "get_redis_pool", no_pool)
    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)
    for content_type in (ContentType.PHOTO, ContentType.VIDEO):
        monkeypatch.setitem(worker_tasks._SENDERS_BY_CONTENT_TYPE, content_type, fake_send_photo)
    monkeypatch.setattr(transfer_service_module, "RETRY_DELAY_SECONDS", 0)


async def _linked_channel(session, ctx, fake_bot):
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await template_service.set_channel_cleanup_rule(session, channel, "external_hyperlink", enabled=False)
    connection = await transfer_service.pair_connection(session, ctx, name="x", base_url=fake_bot["url"], code=CODE)
    await transfer_service.link_destination(session, ctx, channel_id=channel.id, connection_id=connection.id, destination=fake_bot["destinations"][0])
    return channel, connection


@pytest.mark.asyncio
async def test_published_text_is_handed_to_the_transfer_bot_once(session, fake_bot, monkeypatch):
    _mock_inline_publish(monkeypatch)
    _, _, ctx = await _ctx(session, 9104)
    channel, _ = await _linked_channel(session, ctx, fake_bot)
    content = await publishing_service.submit_direct_content(
        session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم", "text_html": "<b>خبر مهم</b>"},
    )
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    assert job.status == JobStatus.PUBLISHED
    (delivery,) = fake_bot["deliveries"]
    assert delivery["key"] == f"dastyar:{job.id}:{channel.id}"
    assert delivery["meta"]["destination_ids"] == ["d-bale"] and delivery["meta"]["content_type"] == "TEXT"
    assert "<b>خبر مهم</b>" in delivery["meta"]["text_html"]
    assert delivery["file"] is None


@pytest.mark.asyncio
async def test_published_photo_uploads_the_file_bytes(session, fake_bot, monkeypatch):
    _mock_inline_publish(monkeypatch)
    monkeypatch.setattr(transfer_service_module, "download_file_bytes", AsyncMock(return_value=b"\xff\xd8jpeg"))
    monkeypatch.setattr(worker_tasks.watermark_service, "apply_for_channel", AsyncMock(return_value=None))
    _, _, ctx = await _ctx(session, 9105)
    channel, _ = await _linked_channel(session, ctx, fake_bot)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.PHOTO, raw_payload={"file_id": "F1", "caption": "عکس"})
    await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    (delivery,) = fake_bot["deliveries"]
    assert delivery["meta"]["content_type"] == "PHOTO" and delivery["file"] == b"\xff\xd8jpeg"


@pytest.mark.asyncio
async def test_media_download_failure_still_sends_the_text(session, fake_bot, monkeypatch):
    _mock_inline_publish(monkeypatch)
    monkeypatch.setattr(transfer_service_module, "download_file_bytes", AsyncMock(side_effect=RuntimeError("file is too big")))
    monkeypatch.setattr(worker_tasks.watermark_service, "apply_for_channel", AsyncMock(return_value=None))
    _, _, ctx = await _ctx(session, 9111)
    channel, _ = await _linked_channel(session, ctx, fake_bot)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.VIDEO, raw_payload={"file_id": "F1", "caption": "ویدئو"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    assert job.status == JobStatus.PUBLISHED
    (delivery,) = fake_bot["deliveries"]
    assert delivery["meta"]["content_type"] == "TEXT" and "ویدئو" in delivery["meta"]["text_html"]


@pytest.mark.asyncio
async def test_transfer_failure_never_fails_the_telegram_publish(session, fake_bot, monkeypatch):
    _mock_inline_publish(monkeypatch)
    fake_bot["fail_deliveries"] = (503, "unavailable")
    _, _, ctx = await _ctx(session, 9106)
    channel, connection = await _linked_channel(session, ctx, fake_bot)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "x", "text_html": "x"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    assert job.status == JobStatus.PUBLISHED
    assert connection.last_error.startswith("unavailable")


# --------------------------------------------------------------------- UI

def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _buttons(answer_mock) -> dict[str, str]:
    markup = answer_mock.await_args.kwargs["reply_markup"]
    buttons = {b.callback_data: b.text for row in markup.inline_keyboard for b in row}
    assert all(len(data.encode()) <= 64 for data in buttons)
    return buttons


@pytest.mark.asyncio
async def test_pair_and_link_a_new_destination_through_the_bot_ui(session, fake_bot, monkeypatch):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    workspace, owner, ctx = await _ctx(session, 9107)
    await subscription_service.ensure_default_plans(session)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    uid = owner.telegram_user_id
    state = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=uid, user_id=uid))
    await state.update_data(workspace_id=workspace.id)

    # pair: list -> add -> bad url -> url -> bad code -> code
    await transfer_bots.on_list(_callback(uid, "tb:list"), session, state)
    assert "tb:add" in _buttons(answer)
    await transfer_bots.on_add(_callback(uid, "tb:add"), session, state)
    await transfer_bots.on_url(_message(uid, "ftp://nope"), session, state)
    assert "http://" in answer.await_args.args[0]
    await transfer_bots.on_url(_message(uid, fake_bot["url"]), session, state)
    await transfer_bots.on_code(_message(uid, "not a code"), session, state)
    await transfer_bots.on_code(_message(uid, CODE.lower()), session, state)
    (connection,) = (await session.execute(select(TransferConnection))).scalars().all()
    assert connection.name == "پیام‌رسان‌های داخلی"
    assert "✅ بله" in answer.await_args.args[0]  # capabilities shown on the detail screen

    # channel: menu -> add (single connection skips picking) -> new -> bale -> name -> chat id
    await transfer_bots.on_channel_menu(_callback(uid, f"chtb:menu:{channel.id}"), session, state)
    await transfer_bots.on_channel_add(_callback(uid, "chtb:add"), session, state)
    assert "chtb:d:0" in _buttons(answer) and "chtb:new" in _buttons(answer)
    await transfer_bots.on_channel_new_destination(_callback(uid, "chtb:new"), session, state)
    assert set(_buttons(answer)) >= {"chtb:m:bale"} and "chtb:m:eitaa" not in _buttons(answer)
    await transfer_bots.on_channel_pick_messenger(_callback(uid, "chtb:m:bale"), session, state)
    await transfer_bots.on_new_destination_name(_message(uid, "کانال دوم"), session, state)
    await transfer_bots.on_new_destination_chat_id(_message(uid, "@second"), session, state)
    (link,) = await transfer_service.list_channel_links(session, ctx, channel.id)
    assert link.destination_name == "کانال دوم" and link.messenger == "bale"

    # pick the existing one too, then unlink it
    await transfer_bots.on_channel_add(_callback(uid, "chtb:add"), session, state)
    await transfer_bots.on_channel_pick_destination(_callback(uid, "chtb:d:0"), session, state)
    links = await transfer_service.list_channel_links(session, ctx, channel.id)
    assert {x.remote_destination_id for x in links} == {"d-bale", link.remote_destination_id}
    await transfer_bots.on_channel_unlink(_callback(uid, f"chtb:rm:{link.id}"), session, state)
    assert len(await transfer_service.list_channel_links(session, ctx, channel.id)) == 1


@pytest.mark.asyncio
async def test_failed_test_message_offers_link_anyway_or_discard(session, fake_bot, monkeypatch):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    fake_bot["test_ok"] = False
    workspace, owner, ctx = await _ctx(session, 9108)
    channel, _ = await _linked_channel(session, ctx, fake_bot)
    uid = owner.telegram_user_id
    state = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=uid, user_id=uid))
    await state.update_data(workspace_id=workspace.id)

    await transfer_bots.on_channel_menu(_callback(uid, f"chtb:menu:{channel.id}"), session, state)
    await transfer_bots.on_channel_add(_callback(uid, "chtb:add"), session, state)
    await transfer_bots.on_channel_new_destination(_callback(uid, "chtb:new"), session, state)
    await transfer_bots.on_channel_pick_messenger(_callback(uid, "chtb:m:bale"), session, state)
    await transfer_bots.on_new_destination_name(_message(uid, "بد"), session, state)
    await transfer_bots.on_new_destination_chat_id(_message(uid, "bad"), session, state)
    assert "شناسه نامعتبر" in answer.await_args.args[0]  # 422 shown, still waiting for a chat id
    await transfer_bots.on_new_destination_chat_id(_message(uid, "@x"), session, state)
    assert "bot is not admin" in answer.await_args.args[0]
    assert {"chtb:force", "chtb:discard"} <= set(_buttons(answer))
    await transfer_bots.on_discard(_callback(uid, "chtb:discard"), session, state)
    assert [d["id"] for d in fake_bot["destinations"]] == ["d-bale"]
    assert len(await transfer_service.list_channel_links(session, ctx, channel.id)) == 1


@pytest.mark.asyncio
async def test_member_without_settings_permission_cannot_pair(session, fake_bot, monkeypatch):
    from dastyar.core.exceptions import PermissionDenied
    from tests.conftest import make_workspace_member

    workspace, _owner, _ = await _ctx(session, 9109)
    member = await make_workspace_member(session, workspace, telegram_user_id=9110, role_key="editor")
    ctx = await resolve_tenant_context(session, member.telegram_user_id, workspace.id)
    with pytest.raises(PermissionDenied):
        await transfer_service.pair_connection(session, ctx, name="x", base_url=fake_bot["url"], code=CODE)
