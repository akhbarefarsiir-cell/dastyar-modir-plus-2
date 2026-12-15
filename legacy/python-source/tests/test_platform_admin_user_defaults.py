""""پنل مدیریت → 🧩 تنظیمات پیش‌فرض کاربران" — the Platform Admin screen
letting admins remove/replace every default asset a workspace gets
automatically: the default watermark logo, the default caption-cleanup
rule bundle, and each of the 5 "🎬 محتوای اینستاگرامی" default
background images. Pure UI over service layers already covered by their
own test files — these tests check the screens themselves: status
rendering, button wiring, and that actions actually flip the underlying
platform-override state.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, Document, PhotoSize
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.platform_admin import user_defaults as ud
from dastyar.bot.states import PlatformUserDefaults
from dastyar.content import caption_rules
from dastyar.content.story_render import default_font_path
from dastyar.services import content_font_service, instagram_content_service, template_service, watermark_service
from tests.test_platform_admin_panel import make_platform_admin

# Real bundled TTF bytes — a fake placeholder isn't parseable font data,
# so render_font_sample() would throw and the merged photo+buttons
# message would silently fall back to a plain text message instead (see
# user_defaults._show_font_weight_screen's except branch).
_REAL_FONT_BYTES = open(default_font_path("medium"), "rb").read()


def _message(user_id: int, text: str | None = None, photo=None, document=None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text, photo=photo, document=document)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


@pytest.mark.asyncio
async def test_menu_lists_the_three_categories(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9901)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_user_defaults_menu(_callback(admin.telegram_user_id, "padmin:userdefaults"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert "padmin:ud_watermark" in datas
    assert "padmin:ud_instagram" in datas
    assert "padmin:ud_fonts" in datas
    assert "padmin:ud_cleanup" in datas


# --- watermark ---

@pytest.mark.asyncio
async def test_watermark_screen_defaults_to_the_standard_status(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9902)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_watermark_screen(_callback(admin.telegram_user_id, "padmin:ud_watermark"), session, state)

    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "پیش‌فرض استاندارد" in text
    assert "padmin:udwm_remove" in _buttons(markup)


@pytest.mark.asyncio
async def test_removing_the_watermark_default_flips_to_removed_and_back(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9903)
    state = await _fsm(admin.telegram_user_id)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ud.on_watermark_remove(_callback(admin.telegram_user_id, "padmin:udwm_remove"), session, state)
    assert (await watermark_service.get_platform_default_status(session))["removed"] is True
    assert "padmin:udwm_restore" in _buttons(answer_mock.await_args.kwargs["reply_markup"])

    await ud.on_watermark_restore(_callback(admin.telegram_user_id, "padmin:udwm_restore"), session, state)
    assert (await watermark_service.get_platform_default_status(session))["removed"] is False


@pytest.mark.asyncio
async def test_replacing_the_watermark_default_via_png_document_upload(session, monkeypatch):
    """Watermark uploads must be a PNG sent as a FILE — a `message.photo`
    (Telegram-compressed to JPEG, transparency flattened) is rejected even
    though it used to be accepted; only a `message.document` with a PNG
    mime type/extension qualifies now.
    """
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9904)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)
    assert await state.get_state() == PlatformUserDefaults.waiting_watermark_upload

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    document = Document(file_id="new-logo-file-id", file_unique_id="u1", file_name="logo.png", mime_type="image/png")
    await ud.on_watermark_upload_received(_message(admin.telegram_user_id, document=document), session, state)

    assert await state.get_state() is None
    status = await watermark_service.get_platform_default_status(session)
    assert status["custom_file_id"] == "new-logo-file-id"
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "padmin:udwm_revert" in _buttons(markup)


@pytest.mark.asyncio
async def test_watermark_upload_rejects_a_non_photo_message(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9905)
    state = await _fsm(admin.telegram_user_id)
    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)

    await ud.on_watermark_upload_received(_message(admin.telegram_user_id, text="not a photo"), session, state)

    assert await state.get_state() == PlatformUserDefaults.waiting_watermark_upload
    assert (await watermark_service.get_platform_default_status(session))["custom_file_id"] is None


@pytest.mark.asyncio
async def test_watermark_upload_rejects_a_compressed_photo(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9909)
    state = await _fsm(admin.telegram_user_id)
    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)

    photo = [PhotoSize(file_id="compressed-photo", file_unique_id="u9", width=200, height=200)]
    await ud.on_watermark_upload_received(_message(admin.telegram_user_id, photo=photo), session, state)

    assert await state.get_state() == PlatformUserDefaults.waiting_watermark_upload
    assert (await watermark_service.get_platform_default_status(session))["custom_file_id"] is None


@pytest.mark.asyncio
async def test_watermark_upload_rejects_a_non_png_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9910)
    state = await _fsm(admin.telegram_user_id)
    await ud.on_watermark_replace_start(_callback(admin.telegram_user_id, "padmin:udwm_replace"), session, state)

    document = Document(file_id="a-jpeg", file_unique_id="u10", file_name="logo.jpg", mime_type="image/jpeg")
    await ud.on_watermark_upload_received(_message(admin.telegram_user_id, document=document), session, state)

    assert await state.get_state() == PlatformUserDefaults.waiting_watermark_upload
    assert (await watermark_service.get_platform_default_status(session))["custom_file_id"] is None


# --- caption defaults ---

@pytest.mark.asyncio
async def test_cleanup_screen_general_bundle_toggle_can_be_disabled_and_enabled(session, monkeypatch):
    # The old standalone "🧹 قواعد پیش‌فرض پاکسازی کپشن" screen was merged
    # into "🧹 پاکسازی پیش‌فرض متن" — its toggle now lives there as an
    # extra row (padmin:udcleanup_general_toggle) alongside the six named
    # rules, instead of its own separate button.
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9906)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_cleanup_general_toggle(_callback(admin.telegram_user_id, "padmin:udcleanup_general_toggle"), session, state)
    assert await template_service.is_caption_defaults_platform_disabled(session) is True

    await ud.on_cleanup_general_toggle(_callback(admin.telegram_user_id, "padmin:udcleanup_general_toggle"), session, state)
    assert await template_service.is_caption_defaults_platform_disabled(session) is False


# --- instagram content defaults ---

@pytest.mark.asyncio
async def test_instagram_list_shows_all_five_kinds(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9907)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_instagram_list(_callback(admin.telegram_user_id, "padmin:ud_instagram"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    for kind in instagram_content_service.KINDS:
        assert f"padmin:udig_kind:{kind}" in datas


@pytest.mark.asyncio
async def test_instagram_kind_remove_and_restore(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9908)
    state = await _fsm(admin.telegram_user_id)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await ud.on_instagram_kind_remove(_callback(admin.telegram_user_id, "padmin:udig_remove:post_single"), session, state)
    status = await instagram_content_service.get_platform_default_status(session, "post_single")
    assert status["removed"] is True

    await ud.on_instagram_kind_restore(_callback(admin.telegram_user_id, "padmin:udig_restore:post_single"), session, state)
    status = await instagram_content_service.get_platform_default_status(session, "post_single")
    assert status["removed"] is False


@pytest.mark.asyncio
async def test_instagram_kind_replace_via_upload_then_revert(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9909)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_instagram_kind_replace_start(_callback(admin.telegram_user_id, "padmin:udig_replace:video_cover"), session, state)
    assert await state.get_state() == PlatformUserDefaults.waiting_instagram_upload

    photo = [PhotoSize(file_id="new-bg-file-id", file_unique_id="u2", width=800, height=1400)]
    await ud.on_instagram_upload_received(_message(admin.telegram_user_id, photo=photo), session, state)
    assert await state.get_state() is None
    status = await instagram_content_service.get_platform_default_status(session, "video_cover")
    assert status["custom_file_id"] == "new-bg-file-id"

    await ud.on_instagram_kind_revert(_callback(admin.telegram_user_id, "padmin:udig_revert:video_cover"), session, state)
    status = await instagram_content_service.get_platform_default_status(session, "video_cover")
    assert status["custom_file_id"] is None


@pytest.mark.asyncio
async def test_instagram_kind_screen_rejects_an_unknown_kind(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9910)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_instagram_kind_screen(_callback(admin.telegram_user_id, "padmin:udig_kind:not_a_real_kind"), session, state)
    answer_mock.assert_not_awaited()


# --- 🔤 فونت‌های پیش‌فرض محتوای اینستاگرامی ---

@pytest.mark.asyncio
async def test_fonts_list_shows_all_three_weights(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9911)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_fonts_list(_callback(admin.telegram_user_id, "padmin:ud_fonts"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    for weight in content_font_service.FONT_WEIGHTS:
        assert f"padmin:udfont_kind:{weight}" in datas


@pytest.mark.asyncio
async def test_font_weight_screen_defaults_to_the_standard_status_with_no_revert_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9912)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_font_weight_screen(_callback(admin.telegram_user_id, "padmin:udfont_kind:bold"), session, state)
    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "پیش‌فرض استاندارد" in text
    assert "padmin:udfont_replace:bold" in _buttons(markup)
    assert "padmin:udfont_revert:bold" not in _buttons(markup)


@pytest.mark.asyncio
async def test_font_weight_screen_rejects_an_unknown_weight(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9913)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_font_weight_screen(_callback(admin.telegram_user_id, "padmin:udfont_kind:not_a_real_weight"), session, state)
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_font_replace_via_ttf_document_upload_then_revert(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9914)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_font_replace_start(_callback(admin.telegram_user_id, "padmin:udfont_replace:medium"), session, state)
    assert await state.get_state() == PlatformUserDefaults.waiting_font_upload

    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    photo_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_photo", photo_mock)
    monkeypatch.setattr("dastyar.integrations.telegram_api.download_file_bytes", AsyncMock(return_value=_REAL_FONT_BYTES))
    document = Document(file_id="new-font-file-id", file_unique_id="fu1", file_name="MyFont-Bold.ttf")
    await ud.on_font_upload_received(_message(admin.telegram_user_id, document=document), session, state)

    assert await state.get_state() is None
    status = await content_font_service.get_font_status(session)
    assert status["medium"] == "new-font-file-id"
    markup = photo_mock.await_args.kwargs["reply_markup"]
    assert "padmin:udfont_revert:medium" in _buttons(markup)

    await ud.on_font_revert(_callback(admin.telegram_user_id, "padmin:udfont_revert:medium"), session, state)
    status = await content_font_service.get_font_status(session)
    assert status["medium"] is None


@pytest.mark.asyncio
async def test_font_upload_rejects_a_non_font_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9915)
    state = await _fsm(admin.telegram_user_id)
    await ud.on_font_replace_start(_callback(admin.telegram_user_id, "padmin:udfont_replace:regular"), session, state)

    document = Document(file_id="not-a-font", file_unique_id="fu2", file_name="notes.txt")
    await ud.on_font_upload_received(_message(admin.telegram_user_id, document=document), session, state)

    assert await state.get_state() == PlatformUserDefaults.waiting_font_upload
    status = await content_font_service.get_font_status(session)
    assert status["regular"] is None


@pytest.mark.asyncio
async def test_font_upload_rejects_a_photo_instead_of_a_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9916)
    state = await _fsm(admin.telegram_user_id)
    await ud.on_font_replace_start(_callback(admin.telegram_user_id, "padmin:udfont_replace:bold"), session, state)

    photo = [PhotoSize(file_id="a-photo", file_unique_id="fu3", width=100, height=100)]
    await ud.on_font_upload_received(_message(admin.telegram_user_id, photo=photo), session, state)

    assert await state.get_state() == PlatformUserDefaults.waiting_font_upload
    status = await content_font_service.get_font_status(session)
    assert status["bold"] is None


# --- 🧹 پاکسازی پیش‌فرض متن (telegram_id/hashtag/link/hyperlink) ---

@pytest.mark.asyncio
async def test_cleanup_screen_lists_all_six_rules_on_by_default(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9917)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_cleanup_screen(_callback(admin.telegram_user_id, "padmin:ud_cleanup"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    assert "padmin:udcleanup_general_toggle" in datas
    for key in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        assert f"padmin:udcleanup_toggle:{key}" in datas
        assert f"padmin:udcleanup_scope:{key}" in datas
        assert f"padmin:udcleanup_info:{key}" in datas
    all_texts = {b.text for row in markup.inline_keyboard for b in row}
    assert any("فعال" in text_ for text_ in all_texts)


@pytest.mark.asyncio
async def test_cleanup_toggle_flips_the_platform_default(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9918)
    state = await _fsm(admin.telegram_user_id)

    # Every rule is on by default — the first toggle turns this one off.
    await ud.on_cleanup_toggle(_callback(admin.telegram_user_id, "padmin:udcleanup_toggle:external_link"), session, state)
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert config["external_link"]["enabled"] is False
    assert config["hashtag"]["enabled"] is True

    await ud.on_cleanup_toggle(_callback(admin.telegram_user_id, "padmin:udcleanup_toggle:external_link"), session, state)
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert config["external_link"]["enabled"] is True


@pytest.mark.asyncio
async def test_cleanup_scope_cycles_between_line_and_match(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9919)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_cleanup_scope(_callback(admin.telegram_user_id, "padmin:udcleanup_scope:hashtag"), session, state)
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert config["hashtag"]["scope"] == caption_rules.CLEANUP_SCOPE_MATCH

    await ud.on_cleanup_scope(_callback(admin.telegram_user_id, "padmin:udcleanup_scope:hashtag"), session, state)
    config = await template_service.get_platform_cleanup_rules_config(session)
    assert config["hashtag"]["scope"] == caption_rules.CLEANUP_SCOPE_LINE


@pytest.mark.asyncio
async def test_cleanup_info_shows_an_example_via_alert(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)
    admin = await make_platform_admin(session, telegram_user_id=9920)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_cleanup_info(_callback(admin.telegram_user_id, "padmin:udcleanup_info:internal_link"), session, state)

    assert answer_mock.await_args.kwargs.get("show_alert") is True
    assert "لینک" in answer_mock.await_args.args[0]


@pytest.mark.asyncio
async def test_cleanup_actions_reject_an_unknown_key(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9921)
    state = await _fsm(admin.telegram_user_id)

    await ud.on_cleanup_toggle(_callback(admin.telegram_user_id, "padmin:udcleanup_toggle:not_a_real_key"), session, state)
    await ud.on_cleanup_scope(_callback(admin.telegram_user_id, "padmin:udcleanup_scope:not_a_real_key"), session, state)
    await ud.on_cleanup_info(_callback(admin.telegram_user_id, "padmin:udcleanup_info:not_a_real_key"), session, state)

    config = await template_service.get_platform_cleanup_rules_config(session)
    assert all(rule["enabled"] for rule in config.values())  # untouched — still the on-by-default state
