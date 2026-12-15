""""🎬 محتوای اینستاگرامی" per-channel handlers — reached from a channel's
own settings screen. Covers: the kind menu/status screens, default
remove/restore/revert, custom background upload, the full generation
wizard (title -> body/items -> preview, every kind but story_digest
taking an optional subtitle), the three preview actions ("📝 تعیین کپشن و
ارسال در کانال" / "💾 نیازی به ارسال در کانال نیست" / "✏️ ویرایش"), and
"🕘 تولیدات اخیر" (listing + reopening still-editable drafts).
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, PhotoSize
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import instagram_content as ig
from dastyar.bot.states import InstagramContentGenerate
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.content import GeneratedContentFile
from dastyar.services import instagram_content_service, subscription_service, workspace_service
from sqlalchemy import select
from tests.conftest import make_workspace_with_owner


def _message(user_id: int, text: str | None = None, photo=None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text, photo=photo)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


async def _make_subscribed_channel(session, *, telegram_user_id: int):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    channel = await workspace_service.create_channel(session, ctx, name="Ch", chat_id="-100987")
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    return channel, owner, fsm


@pytest.mark.asyncio
async def test_menu_lists_all_five_kinds(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7701)

    await ig.on_ig_menu(_callback(owner.telegram_user_id, f"ig:menu:{channel.id}"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    for kind in instagram_content_service.KINDS:
        assert f"ig:kind:{channel.id}:{kind}" in datas


@pytest.mark.asyncio
async def test_menu_blocked_without_active_subscription(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7702, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="Ch", chat_id="-1")
    fsm = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await ig.on_ig_menu(_callback(owner.telegram_user_id, f"ig:menu:{channel.id}"), session, fsm)

    text = answer_mock.await_args.args[0]
    assert "اشتراک" in text  # content.need_subscription message, not the kind list


@pytest.mark.asyncio
async def test_kind_screen_shows_default_status_and_remove_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7703)

    await ig.on_ig_kind(_callback(owner.telegram_user_id, f"ig:kind:{channel.id}:story_single"), session, fsm)

    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "پیش‌فرض" in text
    assert f"ig:rmdef:{channel.id}:story_single" in _buttons(markup)
    assert f"ig:chbg:{channel.id}:story_single" in _buttons(markup)


@pytest.mark.asyncio
async def test_remove_default_then_kind_screen_offers_restore(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7704)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_remove_default(_callback(owner.telegram_user_id, f"ig:rmdef:{channel.id}:video_cover"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert f"ig:restoredef:{channel.id}:video_cover" in _buttons(markup)
    assert f"ig:rmdef:{channel.id}:video_cover" not in _buttons(markup)


@pytest.mark.asyncio
async def test_restore_default_brings_back_the_remove_button(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7705)
    await instagram_content_service.set_default_removed(session, channel, "post_single", True)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_restore_default(_callback(owner.telegram_user_id, f"ig:restoredef:{channel.id}:post_single"), session, fsm)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert f"ig:rmdef:{channel.id}:post_single" in _buttons(markup)


@pytest.mark.asyncio
async def test_custom_background_upload_flow(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7706)

    await ig.on_ig_change_background_start(_callback(owner.telegram_user_id, f"ig:chbg:{channel.id}:post_multi"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_custom_background

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    photo = [PhotoSize(file_id="uploaded-file-id", file_unique_id="u1", width=800, height=600)]
    await ig.on_ig_custom_background_received(_message(owner.telegram_user_id, photo=photo), session, fsm)

    assert await fsm.get_state() is None
    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "سفارشی" in text
    assert f"ig:revert:{channel.id}:post_multi" in _buttons(markup)
    # Requirement: the "change image/settings" button stays after applying a custom one.
    assert f"ig:chbg:{channel.id}:post_multi" in _buttons(markup)


@pytest.mark.asyncio
async def test_custom_background_upload_rejects_a_non_photo_message(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7707)
    await ig.on_ig_change_background_start(_callback(owner.telegram_user_id, f"ig:chbg:{channel.id}:story_single"), session, fsm)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_custom_background_received(_message(owner.telegram_user_id, text="not a photo"), session, fsm)

    assert await fsm.get_state() == InstagramContentGenerate.waiting_custom_background
    assert instagram_content_service.channel_kind_status((await session.get(type(channel), channel.id)), "story_single") == "default"


# --- the full generation wizard ---

def _mock_send_photo_bytes(monkeypatch, counter_start=100):
    calls = []
    counter = {"n": counter_start}

    async def _fake(chat_id, file_bytes, **kwargs):
        counter["n"] += 1
        result = {"message_id": counter["n"], "photo": [{"file_id": f"file-{counter['n']}"}]}
        calls.append((chat_id, result))
        return result

    monkeypatch.setattr(ig, "send_photo_bytes", _fake)
    return calls


@pytest.mark.asyncio
async def test_story_single_wizard_title_then_body_produces_a_preview_with_controls(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7708)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:story_single"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_title

    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان تست"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_body

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)

    assert await fsm.get_state() is None
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert "ig:send_caption" in datas
    assert "ig:save_draft" in datas
    assert "ig:edit" in datas
    data = await fsm.get_data()
    assert data["ig_draft_id"]

    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert draft.file_ids == ["file-101"]
    assert draft.status == "draft"


@pytest.mark.asyncio
async def test_video_cover_also_goes_through_the_optional_body_step(session, monkeypatch):
    """Requirement: every kind except story_digest must offer an optional
    subtitle — video_cover used to skip straight from title to
    generation with no way to add one at all.
    """
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7709)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="کاور ویدیو"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_body

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="زیرتیتر اختیاری"), session, fsm)

    assert await fsm.get_state() is None
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "ig:send_caption" in _buttons(markup)
    data = await fsm.get_data()
    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert draft.body == "زیرتیتر اختیاری"


@pytest.mark.asyncio
async def test_video_cover_body_is_optional(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7714)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="کاور ویدیو"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)

    assert await fsm.get_state() is None
    data = await fsm.get_data()
    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert draft.body is None


@pytest.mark.asyncio
async def test_story_digest_collects_up_to_five_items(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7710)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:story_digest"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="دایجست"), session, fsm)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    items_text = "\n".join([f"خبر {i}" for i in range(1, 8)])  # 7 lines, should cap at 5
    await ig.on_ig_body(_message(owner.telegram_user_id, text=items_text), session, fsm)

    assert await fsm.get_state() is None
    data = await fsm.get_data()
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "ig:send_caption" in _buttons(markup)
    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert len(draft.items) == 5


@pytest.mark.asyncio
async def test_post_multi_wizard_produces_multiple_preview_slides(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7711)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:post_multi"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان"), session, fsm)
    long_body = "این یک جمله نمونه برای تست صفحه‌بندی خودکار متن طولانی است. " * 40
    await ig.on_ig_body(_message(owner.telegram_user_id, text=long_body), session, fsm)

    data = await fsm.get_data()
    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert len(draft.file_ids) >= 2


@pytest.mark.asyncio
async def test_edit_restarts_the_wizard_from_title_and_updates_the_same_draft(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    monkeypatch.setattr(ig, "delete_message", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7712)
    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان اول"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    data = await fsm.get_data()
    original_draft_id = data["ig_draft_id"]

    await ig.on_ig_edit(_callback(owner.telegram_user_id, "ig:edit"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_title

    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان دوم"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)

    data = await fsm.get_data()
    assert data["ig_draft_id"] == original_draft_id  # same row, not a new one
    draft = await instagram_content_service.get_draft(session, original_draft_id)
    assert draft.title == "عنوان دوم"

    rows = (await session.execute(select(GeneratedContentFile))).scalars().all()
    assert len(rows) == 1  # editing never creates a second row


@pytest.mark.asyncio
async def test_send_caption_posts_to_the_channel_with_caption_and_marks_the_draft_sent(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7713)
    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    data = await fsm.get_data()
    draft_id = data["ig_draft_id"]

    await ig.on_ig_send_caption_start(_callback(owner.telegram_user_id, "ig:send_caption"), session, fsm)
    assert await fsm.get_state() == InstagramContentGenerate.waiting_caption

    send_photo_mock = AsyncMock(return_value={})
    monkeypatch.setattr(ig, "send_photo", send_photo_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await ig.on_ig_caption_received(_message(owner.telegram_user_id, text="کپشن دلخواه"), session, fsm)

    send_photo_mock.assert_awaited_once_with(channel.chat_id, "file-101", caption="کپشن دلخواه")
    text = answer_mock.await_args.args[0]
    assert "1" in text  # sent=1

    draft = await session.get(GeneratedContentFile, draft_id)
    assert draft.status == "sent"
    # No longer offered in "🕘 تولیدات اخیر" once sent.
    assert draft not in await instagram_content_service.list_active_drafts(session, channel.id)


@pytest.mark.asyncio
async def test_send_caption_skip_dash_sends_with_no_caption(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7715)
    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    await ig.on_ig_send_caption_start(_callback(owner.telegram_user_id, "ig:send_caption"), session, fsm)

    send_photo_mock = AsyncMock(return_value={})
    monkeypatch.setattr(ig, "send_photo", send_photo_mock)
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())

    await ig.on_ig_caption_received(_message(owner.telegram_user_id, text="-"), session, fsm)

    send_photo_mock.assert_awaited_once_with(channel.chat_id, "file-101", caption="")


@pytest.mark.asyncio
async def test_save_draft_button_confirms_without_sending_anything(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7716)
    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    data = await fsm.get_data()

    send_photo_mock = AsyncMock()
    monkeypatch.setattr(ig, "send_photo", send_photo_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await ig.on_ig_save_draft(_callback(owner.telegram_user_id, "ig:save_draft"), session, fsm)

    send_photo_mock.assert_not_awaited()
    draft = await instagram_content_service.get_draft(session, data["ig_draft_id"])
    assert draft.status == "draft"  # still a draft — nothing was sent


# --- "🕘 تولیدات اخیر" ---

@pytest.mark.asyncio
async def test_recent_productions_lists_drafts_and_excludes_sent_ones(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7717)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="پیش‌نویس باقی‌مانده"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)

    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:post_single"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="ارسال‌شده"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    monkeypatch.setattr(ig, "send_photo", AsyncMock(return_value={}))
    await ig.on_ig_send_caption_start(_callback(owner.telegram_user_id, "ig:send_caption"), session, fsm)
    await ig.on_ig_caption_received(_message(owner.telegram_user_id, text="-"), session, fsm)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ig.on_ig_recent_list(_callback(owner.telegram_user_id, f"ig:recent:{channel.id}"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    labels = [b.text for row in markup.inline_keyboard for b in row]
    assert any("پیش‌نویس باقی‌مانده" in label for label in labels)
    assert not any("ارسال‌شده" in label for label in labels)


@pytest.mark.asyncio
async def test_reopening_a_recent_draft_shows_edit_send_and_save_controls(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _mock_send_photo_bytes(monkeypatch)
    channel, owner, fsm = await _make_subscribed_channel(session, telegram_user_id=7718)
    await ig.on_ig_create_start(_callback(owner.telegram_user_id, f"ig:mk:{channel.id}:video_cover"), session, fsm)
    await ig.on_ig_title(_message(owner.telegram_user_id, text="عنوان"), session, fsm)
    await ig.on_ig_body(_message(owner.telegram_user_id, text="-"), session, fsm)
    data = await fsm.get_data()
    draft_id = data["ig_draft_id"]

    delete_mock = AsyncMock()
    monkeypatch.setattr(ig, "delete_message", delete_mock)
    send_photo_mock = AsyncMock(return_value={"message_id": 555})
    monkeypatch.setattr(ig, "send_photo", send_photo_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    fresh_fsm = await _fsm(channel.workspace_id, user_id=owner.telegram_user_id)
    await ig.on_ig_recent_open(_callback(owner.telegram_user_id, f"ig:recent_open:{draft_id}"), session, fresh_fsm)

    delete_mock.assert_awaited_once()  # old preview message cleaned up
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert "ig:send_caption" in datas
    assert "ig:save_draft" in datas
    assert "ig:edit" in datas

    reopened_data = await fresh_fsm.get_data()
    assert reopened_data["ig_draft_id"] == draft_id
    assert reopened_data["ig_title"] == "عنوان"

    draft = await session.get(GeneratedContentFile, draft_id)
    assert draft.message_ids == [555]  # replaced with the freshly re-sent copy
