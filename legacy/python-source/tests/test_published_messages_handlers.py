""""📊 گزارش‌ها → 🗂 آخرین پیام‌های منتشرشده" handlers: the entry button on
the Reports screen, the list (with per-row ✏️ ویرایش / 🗑 حذف and a
☑️/⬜️ bulk-select toggle, same pattern as `story.py`'s
`_channel_keyboard`), the single-edit text-input flow, single delete
(with confirm), and bulk delete of only the selected rows.
"""

import datetime
from unittest.mock import AsyncMock

import pytest
from aiogram.exceptions import TelegramBadRequest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.methods import EditMessageText
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser
from sqlalchemy import select

from dastyar.bot.handlers import published_messages as pubm
from dastyar.bot.handlers import queue_reports
from dastyar.bot.states import PublishedMessagesManage
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.content import PublishedMessage
from dastyar.models.enums import ContentType
from dastyar.services import published_messages_service, subscription_service, workspace_service
from tests.conftest import make_workspace_with_owner


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


async def _make_subscribed_workspace(session, *, telegram_user_id: int):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    channel = await workspace_service.create_channel(session, ctx, name="Ch", chat_id="-100987")
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    return channel, ctx, owner, fsm


@pytest.mark.asyncio
async def test_reports_screen_offers_the_published_messages_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9101)

    await queue_reports.on_reports(_message(owner.telegram_user_id), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "pubmsg:list" in _buttons(markup)


@pytest.mark.asyncio
async def test_list_shows_each_message_with_toggle_edit_and_delete_buttons(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9102)
    row = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="سلام",
    )

    await pubm.on_pubmsg_list(_message(owner.telegram_user_id), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert f"pubmsg:toggle:{row.id}" in datas
    assert f"pubmsg:edit_start:{row.id}" in datas
    assert f"pubmsg:delete_start:{row.id}" in datas
    assert "pubmsg:bulk_delete_start" not in datas  # nothing selected yet


@pytest.mark.asyncio
async def test_empty_list_shows_a_back_button_only(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9103)

    await pubm.on_pubmsg_list(_message(owner.telegram_user_id), session, fsm)

    text = answer_mock.await_args.args[0]
    assert "هنوز" in text


@pytest.mark.asyncio
async def test_toggle_selects_the_row_and_shows_the_bulk_delete_button(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9104)
    row = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="سلام",
    )

    await pubm.on_toggle(_callback(owner.telegram_user_id, f"pubmsg:toggle:{row.id}"), session, fsm)

    data = await fsm.get_data()
    assert data["pubmsg_selected"] == [row.id]
    edit_text_mock = TgMessage.edit_text
    markup = edit_text_mock.await_args.kwargs["reply_markup"]
    assert "pubmsg:bulk_delete_start" in _buttons(markup)

    # toggling again de-selects it
    await pubm.on_toggle(_callback(owner.telegram_user_id, f"pubmsg:toggle:{row.id}"), session, fsm)
    data = await fsm.get_data()
    assert data["pubmsg_selected"] == []


@pytest.mark.asyncio
async def test_edit_flow_updates_a_photo_messages_caption(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    edit_caption_mock = AsyncMock()
    monkeypatch.setattr(published_messages_service, "edit_message_caption", edit_caption_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9105)
    row = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.PHOTO, chat_id=channel.chat_id, message_id=5, caption="old",
    )

    await pubm.on_edit_start(_callback(owner.telegram_user_id, f"pubmsg:edit_start:{row.id}"), session, fsm)
    assert await fsm.get_state() == PublishedMessagesManage.waiting_new_caption

    await pubm.on_new_text_received(_message(owner.telegram_user_id, text="کپشن جدید"), session, fsm)

    edit_caption_mock.assert_awaited_once_with(channel.chat_id, 5, "کپشن جدید")
    assert await fsm.get_state() is None
    await session.refresh(row)
    assert row.caption == "کپشن جدید"


@pytest.mark.asyncio
async def test_edit_flow_reports_failure_and_stays_in_the_wizard_when_telegram_rejects_it(session, monkeypatch):
    from dastyar.integrations.telegram_api import TelegramAPIError

    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(published_messages_service, "edit_message_text", AsyncMock(side_effect=TelegramAPIError("gone")))
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9106)
    row = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=6, caption="old",
    )
    await pubm.on_edit_start(_callback(owner.telegram_user_id, f"pubmsg:edit_start:{row.id}"), session, fsm)

    await pubm.on_new_text_received(_message(owner.telegram_user_id, text="متن جدید"), session, fsm)

    assert await fsm.get_state() == PublishedMessagesManage.waiting_new_caption  # still in the wizard
    await session.refresh(row)
    assert row.caption == "old"  # unchanged


@pytest.mark.asyncio
async def test_delete_confirm_removes_the_message_row(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    monkeypatch.setattr(published_messages_service, "delete_channel_message", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9107)
    row = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=7, caption="حذف شو",
    )

    await pubm.on_delete_start(_callback(owner.telegram_user_id, f"pubmsg:delete_start:{row.id}"), session, fsm)
    data = await fsm.get_data()
    assert data["pubmsg_delete_id"] == row.id

    await pubm.on_delete_confirm(_callback(owner.telegram_user_id, "pubmsg:delete_confirm"), session, fsm)

    remaining = (await session.execute(select(PublishedMessage))).scalars().all()
    assert remaining == []


@pytest.mark.asyncio
async def test_bulk_delete_removes_only_the_selected_messages(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    monkeypatch.setattr(published_messages_service, "delete_channel_message", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9108)
    row_a = await published_messages_service.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=8, caption="a")
    row_b = await published_messages_service.record_published_message(session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=9, caption="b")

    await pubm.on_toggle(_callback(owner.telegram_user_id, f"pubmsg:toggle:{row_a.id}"), session, fsm)
    await pubm.on_bulk_delete_confirm(_callback(owner.telegram_user_id, "pubmsg:bulk_delete_confirm"), session, fsm)

    remaining_ids = {r.id for r in (await session.execute(select(PublishedMessage))).scalars().all()}
    assert remaining_ids == {row_b.id}
    data = await fsm.get_data()
    assert data["pubmsg_selected"] == []


@pytest.mark.asyncio
async def test_bulk_delete_start_without_a_selection_shows_an_alert_instead_of_prompting(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9109)

    await pubm.on_bulk_delete_start(_callback(owner.telegram_user_id, "pubmsg:bulk_delete_start"), session, fsm)

    answer_mock.assert_awaited_once()
    assert answer_mock.await_args.kwargs.get("show_alert") is True


# --- "🔎 گزارش پیشرفته": time-range + per-admin filter ---

@pytest.mark.asyncio
async def test_reports_screen_offers_the_advanced_report_button(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9201)

    await queue_reports.on_reports(_message(owner.telegram_user_id), session, fsm)

    markup = TgMessage.answer.await_args.kwargs["reply_markup"]
    assert "pubmsg:report_start" in _buttons(markup)


@pytest.mark.asyncio
async def test_report_start_defaults_to_all_time_and_all_admins(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9202)

    await pubm.on_report_start(_message(owner.telegram_user_id), session, fsm)

    text = answer_mock.await_args.args[0]
    assert "گزارش پیشرفته" in text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    button_texts = {b.text for row in markup.inline_keyboard for b in row}
    assert any("همه (بدون محدودیت)" in txt for txt in button_texts)
    assert any("همه ادمین‌ها" in txt for txt in button_texts)


@pytest.mark.asyncio
async def test_range_menu_offers_all_five_presets(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9203)

    await pubm.on_report_range_menu(_callback(owner.telegram_user_id, "pubmsg:report_range_menu"), session, fsm)

    markup = TgMessage.edit_text.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    for key in ("today", "yesterday", "last7", "last30", "all"):
        assert f"pubmsg:report_range:{key}" in datas


@pytest.mark.asyncio
async def test_setting_the_range_persists_it_and_shows_it_on_the_filter_screen(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9204)

    await pubm.on_report_range_set(_callback(owner.telegram_user_id, "pubmsg:report_range:last7"), session, fsm)

    data = await fsm.get_data()
    assert data["report_range"] == "last7"
    markup = TgMessage.edit_text.await_args.kwargs["reply_markup"]
    button_texts = {b.text for row in markup.inline_keyboard for b in row}
    assert any("۷ روز اخیر" in txt for txt in button_texts)


@pytest.mark.asyncio
async def test_sender_menu_lists_only_admins_who_actually_published_something(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9205)
    await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=owner.id,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="x",
    )

    await pubm.on_report_sender_menu(_callback(owner.telegram_user_id, "pubmsg:report_sender_menu"), session, fsm)

    markup = TgMessage.edit_text.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert "pubmsg:report_sender:all" in datas
    assert f"pubmsg:report_sender:{owner.id}" in datas


@pytest.mark.asyncio
async def test_setting_the_sender_persists_it(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9206)

    await pubm.on_report_sender_set(_callback(owner.telegram_user_id, f"pubmsg:report_sender:{owner.id}"), session, fsm)
    data = await fsm.get_data()
    assert data["report_sender_id"] == owner.id

    await pubm.on_report_sender_set(_callback(owner.telegram_user_id, "pubmsg:report_sender:all"), session, fsm)
    data = await fsm.get_data()
    assert data["report_sender_id"] is None


@pytest.mark.asyncio
async def test_report_show_applies_both_filters_combined(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9207)

    matching = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=owner.id,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=1, caption="امروز و من",
    )
    # a message from 10 days ago, same admin — must NOT show up under "last7"
    old = await published_messages_service.record_published_message(
        session, workspace_id=ctx.workspace_id, channel_id=channel.id, job_id=None, sender_user_id=owner.id,
        content_type=ContentType.TEXT, chat_id=channel.chat_id, message_id=2, caption="قدیمی",
    )
    old.created_at = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=10)
    await session.flush()

    await fsm.update_data(report_range="last7", report_sender_id=owner.id)
    await pubm.on_report_show(_callback(owner.telegram_user_id, "pubmsg:report_show"), session, fsm)

    text = TgMessage.edit_text.await_args.args[0]
    assert "امروز و من" in text
    assert "قدیمی" not in text


@pytest.mark.asyncio
async def test_report_show_with_no_matches_shows_the_empty_message(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9208)

    await pubm.on_report_show(_callback(owner.telegram_user_id, "pubmsg:report_show"), session, fsm)

    text = TgMessage.edit_text.await_args.args[0]
    assert "یافت نشد" in text


@pytest.mark.asyncio
async def test_report_reset_clears_both_filters(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock())
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9209)
    await fsm.update_data(report_range="last30", report_sender_id=owner.id)

    await pubm.on_report_reset(_callback(owner.telegram_user_id, "pubmsg:report_reset"), session, fsm)

    data = await fsm.get_data()
    assert data["report_range"] == "all"
    assert data["report_sender_id"] is None


def _not_modified_error() -> TelegramBadRequest:
    method = EditMessageText(chat_id=1, message_id=1, text="x")
    return TelegramBadRequest(method=method, message="Bad Request: message is not modified")


@pytest.mark.asyncio
async def test_report_reset_on_an_already_default_screen_does_not_crash(session, monkeypatch):
    """Real production bug: clicking "♻️ پاک‌کردن فیلترها" while the filters
    are already at their default re-renders byte-for-byte the same
    text+keyboard — Telegram's editMessageText then rejects it with
    "Bad Request: message is not modified", which used to bubble up as
    the bot's generic error screen on a button that had nothing to do.
    """
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock(side_effect=_not_modified_error()))
    channel, ctx, owner, fsm = await _make_subscribed_workspace(session, telegram_user_id=9210)
    await fsm.update_data(report_range="all", report_sender_id=None)

    await pubm.on_report_reset(_callback(owner.telegram_user_id, "pubmsg:report_reset"), session, fsm)

    data = await fsm.get_data()
    assert data["report_range"] == "all"
    assert data["report_sender_id"] is None


@pytest.mark.asyncio
async def test_safe_edit_text_reraises_a_different_bad_request(session, monkeypatch):
    other_error = TelegramBadRequest(method=EditMessageText(chat_id=1, message_id=1, text="x"), message="Bad Request: chat not found")
    monkeypatch.setattr(TgMessage, "edit_text", AsyncMock(side_effect=other_error))

    with pytest.raises(TelegramBadRequest):
        await pubm._safe_edit_text(_message(1), "text", None)
