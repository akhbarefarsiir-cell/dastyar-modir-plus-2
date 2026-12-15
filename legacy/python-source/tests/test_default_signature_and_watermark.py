"""New per-channel defaults requested for every channel, existing and new:

- The platform signature (DEFAULT_CHANNEL_SIGNATURE in .env) applies to every
  channel unless the channel sets its own custom signature or explicitly
  turns the default off (`chsig:toggledefault:`).
- A bundled logo image applies bottom-right on every channel's photos
  unless the channel sets its own watermark or explicitly turns the
  default off (`chwm:toggledefault:`).
- A custom signature typed with Telegram-native bold/italic/etc formatting
  keeps that formatting (via `message.html_text`, not `.text`) — every
  publish send already uses parse_mode="HTML".
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, MessageEntity
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_settings
from dastyar.config import get_settings
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.content import Content, PublishingJob
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.services import template_service, workspace_service
from dastyar.workers import tasks as worker_tasks
from tests.conftest import make_workspace_with_owner


TEST_SIGNATURE = "🆔 <b>اخبار فارسی</b> را دنبال کنید\n🔗 @example"


@pytest.fixture(autouse=True)
def _platform_default_signature(monkeypatch):
    # The default signature now comes from .env (DEFAULT_CHANNEL_SIGNATURE).
    monkeypatch.setattr(get_settings(), "default_channel_signature", TEST_SIGNATURE)


def _message(user_id: int, text: str | None = None, entities: list[MessageEntity] | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text, entities=entities)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


async def _ctx_and_channel(session, telegram_user_id: int, name: str):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name=name)
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    return ctx, channel


# --- publish-time behavior (workers/tasks.py) ---

@pytest.mark.asyncio
async def test_a_channel_that_never_configured_anything_gets_the_default_signature(session):
    ctx, channel = await _ctx_and_channel(session, 8501, "WS")
    assert channel.signature_text is None
    assert channel.signature_default_disabled is False  # true for new channels, and for existing ones after the migration

    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert caption == f"خبر\n\n{workspace_service.default_channel_signature()}"
    assert "<b>اخبار فارسی</b>" in caption


@pytest.mark.asyncio
async def test_disabling_the_default_signature_leaves_the_caption_plain(session):
    ctx, channel = await _ctx_and_channel(session, 8502, "WS")
    await workspace_service.set_channel_signature_default_disabled(session, ctx, channel.id, True)

    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert caption == "خبر"


@pytest.mark.asyncio
async def test_a_custom_signature_wins_over_the_default(session):
    ctx, channel = await _ctx_and_channel(session, 8503, "WS")
    await workspace_service.set_channel_signature_text(session, ctx, channel.id, "امضای خودم")

    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert caption == "خبر\n\nامضای خودم"


@pytest.mark.asyncio
async def test_a_template_signature_still_wins_over_the_default(session):
    """Regression guard: the platform default must only kick in once
    NOTHING else (custom text, job template, channel template) produced a
    signature — not unconditionally whenever `signature_text` is unset."""
    ctx, channel = await _ctx_and_channel(session, 8504, "WS")
    template = await template_service.create_template(session, ctx, name="T", content_type=ContentType.TEXT, config={"signature": "امضای قالب"})
    await workspace_service.set_channel_signature_template(session, ctx, channel.id, template.id)

    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert caption == "خبر\n\nامضای قالب"


# --- bot UI: signature screen default toggle ---

@pytest.mark.asyncio
async def test_signature_menu_shows_the_default_active_state_with_a_disable_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    ctx, channel = await _ctx_and_channel(session, 8505, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8505)

    await channel_settings._signature_menu(_message(8505), session, state, channel.id)

    sent_text = answer_mock.await_args.args[0]
    assert "اخبار فارسی" in sent_text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chsig:toggledefault:{channel.id}" in datas


@pytest.mark.asyncio
async def test_toggling_off_and_back_on_the_default_signature(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    ctx, channel = await _ctx_and_channel(session, 8506, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8506)

    await channel_settings.on_signature_toggle_default(_callback(8506, f"chsig:toggledefault:{channel.id}"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_default_disabled is True

    await channel_settings.on_signature_toggle_default(_callback(8506, f"chsig:toggledefault:{channel.id}"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_default_disabled is False


@pytest.mark.asyncio
async def test_clearing_a_custom_signature_falls_back_to_the_default(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    ctx, channel = await _ctx_and_channel(session, 8507, "WS")
    await workspace_service.set_channel_signature_text(session, ctx, channel.id, "سفارشی")

    await channel_settings.on_signature_clear(_callback(8507, f"chsig:clear:{channel.id}"), session, state=await _fsm(ctx.workspace_id, user_id=8507))

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text is None
    assert refreshed.signature_default_disabled is False  # default reappears, not "no signature"


# --- bot UI: preserving user-typed formatting ---

@pytest.mark.asyncio
async def test_a_bold_word_in_a_new_signature_survives_as_html(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    ctx, channel = await _ctx_and_channel(session, 8508, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8508)
    await state.update_data(chsig_channel_id=channel.id)
    from dastyar.bot.states import ChannelSignatureSetup
    await state.set_state(ChannelSignatureSetup.waiting_text)

    # "دنبال کنید" bold, matching how Telegram reports a bold selection.
    message = _message(8508, text="این متن دنبال کنید مهم است", entities=[MessageEntity(type="bold", offset=8, length=10)])
    await channel_settings.on_signature_text_received(message, session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text == "این متن <b>دنبال کنید</b> مهم است"


@pytest.mark.asyncio
async def test_plain_text_with_html_special_characters_is_escaped_not_broken(session, monkeypatch):
    """A literal "<"/"&" typed into a signature must not corrupt the HTML
    parse_mode every publish send uses."""
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())

    ctx, channel = await _ctx_and_channel(session, 8509, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8509)
    await state.update_data(chsig_channel_id=channel.id)
    from dastyar.bot.states import ChannelSignatureSetup
    await state.set_state(ChannelSignatureSetup.waiting_text)

    message = _message(8509, text="AT&T <best>")
    await channel_settings.on_signature_text_received(message, session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.signature_text == "AT&amp;T &lt;best&gt;"


# --- bot UI: watermark screen default toggle ---

@pytest.mark.asyncio
async def test_watermark_menu_shows_the_default_active_state_with_a_disable_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    ctx, channel = await _ctx_and_channel(session, 8510, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8510)

    await channel_settings.on_watermark_menu(_callback(8510, f"chwm:menu:{channel.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"chwm:toggledefault:{channel.id}" in datas


@pytest.mark.asyncio
async def test_toggling_off_and_back_on_the_default_watermark(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    ctx, channel = await _ctx_and_channel(session, 8511, "WS")
    state = await _fsm(ctx.workspace_id, user_id=8511)

    await channel_settings.on_watermark_toggle_default(_callback(8511, f"chwm:toggledefault:{channel.id}"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.watermark_default_disabled is True

    await channel_settings.on_watermark_toggle_default(_callback(8511, f"chwm:toggledefault:{channel.id}"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.watermark_default_disabled is False


@pytest.mark.asyncio
async def test_no_platform_default_means_no_signature_and_no_default_toggle(session, monkeypatch):
    monkeypatch.setattr(get_settings(), "default_channel_signature", "")
    ctx, channel = await _ctx_and_channel(session, 8590, "WS")

    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()
    assert await worker_tasks._build_channel_caption(session, content, channel, job) == "خبر"

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    fsm = await _fsm(ctx.workspace_id, user_id=8590)
    await channel_settings._signature_menu(_message(8590), session, fsm, channel.id)
    rows = answer_mock.call_args.kwargs["reply_markup"].inline_keyboard
    assert not any(b.callback_data.startswith("chsig:toggledefault:") for row in rows for b in row)
