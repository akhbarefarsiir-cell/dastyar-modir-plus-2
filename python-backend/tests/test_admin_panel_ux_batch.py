"""Regression tests for a batch of UX requests:

1. Platform Admin can edit a plan's NAME, not just its price.
2. Every watermark-logo upload (workspace default, per-channel, platform
   default) must be a PNG sent as a FILE, never a compressed photo.
3. Starting a watermark replace shows the CURRENT logo first, so the admin
   knows what's configured before deciding to change it.
4. Starting a platform-default font replace shows a rendered sample of the
   CURRENT font plus its real name, before asking for a new upload.
5. "📌 کانال‌های پیش‌فرض" with zero active channels still has a back button.
6. The caption-cleanup rule kind picker explains what each kind does with
   a concrete example, not just a bare label.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, Document
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_settings, channels, formatting_rules, watermark
from dastyar.bot.handlers.common import png_document_file_id
from dastyar.bot.handlers.platform_admin import plans as padmin_plans
from dastyar.bot.handlers.platform_admin import user_defaults as ud
from dastyar.bot.states import EditPlanName
from dastyar.content.font_preview import font_display_name, render_font_sample
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.services import subscription_service, workspace_service, workspace_settings_service
from dastyar.services.watermark_service import SETTING_KEY
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, text: str | None = None, document=None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text, document=document)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(*, user_id: int, workspace_id: str | None = None) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    if workspace_id:
        await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


# --- 1. plan name edit ---

@pytest.mark.asyncio
async def test_plan_name_edit_button_present_and_updates_the_name(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    admin = await make_platform_admin(session, telegram_user_id=9911)
    state = await _fsm(user_id=admin.telegram_user_id)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")

    await padmin_plans.on_plan_detail(_callback(admin.telegram_user_id, f"padmin:plan:{basic.id}"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert f"padmin:plan_name:{basic.id}" in _buttons(markup)

    await padmin_plans.on_plan_name_start(_callback(admin.telegram_user_id, f"padmin:plan_name:{basic.id}"), session, state)
    assert await state.get_state() == EditPlanName.waiting_name

    await padmin_plans.on_plan_name_set(_message(admin.telegram_user_id, text="پلن پایه جدید"), session, state)
    assert await state.get_state() is None

    from sqlalchemy import select

    from dastyar.models.subscription import Plan

    refreshed = (await session.execute(select(Plan).where(Plan.id == basic.id))).scalar_one()
    assert refreshed.name == "پلن پایه جدید"


# --- 2 & 3. PNG-only watermark uploads + current-logo preview ---

def test_png_document_file_id_accepts_only_png_documents():
    png_doc = Document(file_id="f1", file_unique_id="u1", file_name="logo.png", mime_type="image/png")
    jpeg_doc = Document(file_id="f2", file_unique_id="u2", file_name="logo.jpg", mime_type="image/jpeg")
    assert png_document_file_id(_message(1, document=png_doc)) == "f1"
    assert png_document_file_id(_message(1, document=jpeg_doc)) is None
    assert png_document_file_id(_message(1, text="x")) is None


@pytest.mark.asyncio
async def test_workspace_watermark_upload_rejects_photo_and_accepts_png_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9912, name="WS")
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)

    from aiogram.types import PhotoSize

    photo_msg = TgMessage(message_id=2, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"), photo=[PhotoSize(file_id="p1", file_unique_id="pu1", width=10, height=10)])
    await watermark.on_logo_received(photo_msg, session, state)
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    assert (await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY)) is None

    png_doc = Document(file_id="wm-png", file_unique_id="u3", file_name="logo.png", mime_type="image/png")
    await watermark.on_logo_received(_message(owner.telegram_user_id, document=png_doc), session, state)
    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY)
    assert config["logo_file_id"] == "wm-png"


@pytest.mark.asyncio
async def test_workspace_watermark_replace_shows_current_logo_first(session, monkeypatch):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9913, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await workspace_settings_service.set_setting(session, ctx.workspace_id, SETTING_KEY, {"logo_file_id": "existing-logo", "position": "br", "enabled": True})
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)

    doc_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_document", doc_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await watermark.on_upload_start(_callback(owner.telegram_user_id, "wm:upload"), session, state)

    doc_mock.assert_awaited_once()
    assert doc_mock.await_args.args[0] == "existing-logo"
    # Regression: the current-logo preview and the "send a new one" prompt
    # + cancel button used to be two separate messages with no gap; now
    # the buttons ride on the SAME document message and .answer() (a
    # second, separate message) is never called.
    assert doc_mock.await_args.kwargs.get("reply_markup") is not None
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_per_channel_watermark_replace_shows_current_logo_and_buttons_in_one_message(session, monkeypatch):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9922, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    channel = await workspace_service.set_channel_watermark_config(session, ctx, channel.id, {"logo_file_id": "existing-channel-logo", "position": "br", "enabled": True})
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)

    doc_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_document", doc_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await channel_settings.on_watermark_upload_start(_callback(owner.telegram_user_id, f"chwm:upload:{channel.id}"), session, state)

    doc_mock.assert_awaited_once()
    assert doc_mock.await_args.args[0] == "existing-channel-logo"
    assert doc_mock.await_args.kwargs.get("reply_markup") is not None
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_platform_default_watermark_replace_shows_current_logo_and_buttons_in_one_message(session, monkeypatch):
    from dastyar.services import watermark_service

    admin = await make_platform_admin(session, telegram_user_id=9923)
    await watermark_service.set_platform_default_custom(session, "existing-platform-logo")
    state = await _fsm(user_id=admin.telegram_user_id)

    doc_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_document", doc_mock)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)

    doc_mock.assert_awaited_once()
    assert doc_mock.await_args.args[0] == "existing-platform-logo"
    assert doc_mock.await_args.kwargs.get("reply_markup") is not None
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_per_channel_watermark_upload_rejects_non_png_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9914, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)
    await state.update_data(wm_channel_id=channel.id)

    jpeg_doc = Document(file_id="bad", file_unique_id="u4", file_name="logo.jpg", mime_type="image/jpeg")
    await channel_settings.on_watermark_logo_received(_message(owner.telegram_user_id, document=jpeg_doc), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.watermark_config is None


@pytest.mark.asyncio
async def test_platform_default_watermark_upload_rejects_photo(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9915)
    state = await _fsm(user_id=admin.telegram_user_id)
    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)

    from aiogram.types import PhotoSize

    from dastyar.services import watermark_service

    photo_msg = TgMessage(message_id=3, date=0, chat=Chat(id=admin.telegram_user_id, type="private"), from_user=TgUser(id=admin.telegram_user_id, is_bot=False, first_name="T"), photo=[PhotoSize(file_id="p2", file_unique_id="pu2", width=10, height=10)])
    await ud.on_watermark_upload_received(photo_msg, session, state)
    assert (await watermark_service.get_platform_default_status(session))["custom_file_id"] is None


# --- 4. font sample preview ---

def test_font_display_name_reads_the_bundled_font_metadata():
    assert "Vazirmatn" in font_display_name("bold", None)


def test_render_font_sample_produces_a_real_png():
    data = render_font_sample("medium", None)
    assert data[:8] == b"\x89PNG\r\n\x1a\n"


@pytest.mark.asyncio
async def test_font_weight_screen_sends_a_sample_of_the_current_font(session, monkeypatch):
    admin = await make_platform_admin(session, telegram_user_id=9916)
    state = await _fsm(user_id=admin.telegram_user_id)

    photo_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_photo", photo_mock)
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())

    await ud.on_font_weight_screen(_callback(admin.telegram_user_id, f"padmin:udfont_kind:bold"), session, state)

    photo_mock.assert_awaited_once()
    caption = photo_mock.await_args.kwargs.get("caption") or photo_mock.await_args.args[-1]
    assert "Vazirmatn" in caption


# --- 5. default-channels empty state keeps a back button ---

@pytest.mark.asyncio
async def test_default_channels_empty_state_still_has_a_back_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9917, name="WS")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)

    await channels.on_default_channels_menu(_message(owner.telegram_user_id), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert markup is not None
    assert "menu:home" in _buttons(markup)


# --- 6. formatting-rule kind picker shows an example per kind ---

@pytest.mark.asyncio
async def test_new_rule_kind_picker_includes_examples(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9918, name="WS")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm(user_id=owner.telegram_user_id, workspace_id=workspace.id)

    await formatting_rules.on_new_rule_start(_callback(owner.telegram_user_id, "fmtrule:new"), session, state)

    text = answer_mock.await_args.args[0]
    assert t("fmtrule.kind_example.CAPTION_LINE_REMOVAL", "fa") in text
