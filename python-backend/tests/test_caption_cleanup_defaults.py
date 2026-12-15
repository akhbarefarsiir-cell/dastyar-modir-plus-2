"""General caption-cleanup rules brought over from the base bot's
clean-caption file, as defaults a workspace can toggle on/off
(`template_service.CAPTION_DEFAULTS_SETTING_KEY`), plus the platform-wide
kill switch a Platform Admin gets on top of that
(`template_service.is_caption_defaults_platform_disabled`). Only the
"important/general" ones were ported, per the explicit scope-down in the
request — not a full port of every rule the base bot had.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import formatting_rules
from dastyar.content import caption_rules
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.content import Content, PublishingJob
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.services import subscription_service, template_service, workspace_service
from dastyar.workers import tasks as worker_tasks
from tests.conftest import make_workspace_with_owner


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


async def _ctx_and_channel(session, telegram_user_id: int, *, with_subscription: bool = False):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    if with_subscription:
        await subscription_service.ensure_default_plans(session)
        await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    return ctx, channel, owner


# --- pure rule-engine behavior ---

def test_default_rules_strip_source_lines_bare_links_and_username_footers():
    text = (
        "عنوان خبر جالب\n"
        "متن اصلی خبر اینجا می‌آید.\n"
        "منبع: خبرگزاری فلان\n"
        "https://example.com/news/123\n"
        "@some_channel"
    )
    rule_dicts = list(caption_rules.DEFAULT_GENERAL_RULES)
    result = caption_rules.apply_rules(text, rule_dicts)
    assert "منبع:" not in result
    assert "https://example.com" not in result
    assert "@some_channel" not in result
    assert "عنوان خبر جالب" in result
    assert "متن اصلی خبر اینجا می‌آید." in result


def test_default_rules_strip_continuation_link_phrases():
    text = "تیتر\nمتن خبر\nادامه مطلب در سایت ما"
    result = caption_rules.apply_rules(text, list(caption_rules.DEFAULT_GENERAL_RULES))
    assert "ادامه مطلب" not in result


def test_default_rules_never_touch_an_in_sentence_url_or_mention():
    # Only a *bare* line (nothing but the link/mention) should be stripped —
    # a link or mention that's part of a real sentence must survive.
    text = "برای اطلاعات بیشتر به https://example.com/x مراجعه کنید و @someone را دنبال کنید."
    result = caption_rules.apply_rules(text, list(caption_rules.DEFAULT_GENERAL_RULES))
    assert result == text


# --- workspace + platform toggle service layer ---

@pytest.mark.asyncio
async def test_defaults_enabled_by_default_for_a_fresh_workspace(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9801)
    assert await template_service.is_caption_defaults_enabled(session, ctx.workspace_id) is True
    rules = await template_service.get_effective_default_rules(session, ctx.workspace_id)
    assert rules == caption_rules.DEFAULT_GENERAL_RULES


@pytest.mark.asyncio
async def test_workspace_can_turn_defaults_off(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9802)
    await template_service.set_caption_defaults_enabled(session, ctx.workspace_id, False)
    assert await template_service.is_caption_defaults_enabled(session, ctx.workspace_id) is False
    assert await template_service.get_effective_default_rules(session, ctx.workspace_id) == []


@pytest.mark.asyncio
async def test_platform_admin_kill_switch_overrides_a_workspace_that_wants_defaults_on(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9803)
    assert await template_service.is_caption_defaults_enabled(session, ctx.workspace_id) is True
    await template_service.set_caption_defaults_platform_disabled(session, True)
    assert await template_service.get_effective_default_rules(session, ctx.workspace_id) == []

    await template_service.set_caption_defaults_platform_disabled(session, False)
    assert await template_service.get_effective_default_rules(session, ctx.workspace_id) == caption_rules.DEFAULT_GENERAL_RULES


# --- publish-time integration ---

@pytest.mark.asyncio
async def test_build_channel_caption_applies_defaults_when_enabled(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9804)
    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم\nمنبع: جایی"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert "منبع:" not in caption
    assert "خبر مهم" in caption


@pytest.mark.asyncio
async def test_build_channel_caption_skips_defaults_when_workspace_disabled_them(session):
    ctx, channel, owner = await _ctx_and_channel(session, 9805)
    await template_service.set_caption_defaults_enabled(session, ctx.workspace_id, False)
    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=ContentType.TEXT, raw_payload={"text": "خبر مهم\nمنبع: جایی"})
    session.add(content)
    await session.flush()
    job = PublishingJob(workspace_id=ctx.workspace_id, content_id=content.id, status=JobStatus.PENDING, schedule_mode=ScheduleMode.IMMEDIATE, channel_ids=[channel.id])
    session.add(job)
    await session.flush()

    caption = await worker_tasks._build_channel_caption(session, content, channel, job)
    assert "منبع: جایی" in caption


# --- bot UI toggle button ---
# The on/off toggle for this bundle now lives in `channel_cleanup_rules.py`'s
# "🧹 پاکسازی پیش‌فرض متن" screen (`chcleanup:general_toggle`), alongside
# the six named default rules — see `tests/test_channel_cleanup_rules_
# handlers.py` for the toggle's own button-grid tests. Kept here only as
# a focused regression check that the underlying workspace-level flag
# (`is_caption_defaults_enabled`) still flips correctly through that entry
# point.

@pytest.mark.asyncio
async def test_toggling_defaults_off_and_back_on_via_cleanup_screen(session, monkeypatch):
    from dastyar.bot.handlers import channel_cleanup_rules

    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    ctx, channel, owner = await _ctx_and_channel(session, 9807)
    fsm = await _fsm(ctx.workspace_id, user_id=owner.telegram_user_id)
    await fsm.update_data(chcleanup_channel_id=channel.id)

    await channel_cleanup_rules.on_cleanup_general_toggle(_callback(owner.telegram_user_id, "chcleanup:general_toggle"), session, fsm)
    assert await template_service.is_caption_defaults_enabled(session, ctx.workspace_id) is False

    await channel_cleanup_rules.on_cleanup_general_toggle(_callback(owner.telegram_user_id, "chcleanup:general_toggle"), session, fsm)
    assert await template_service.is_caption_defaults_enabled(session, ctx.workspace_id) is True
