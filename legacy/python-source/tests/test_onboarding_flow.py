"""Onboarding funnel redesign: per-channel Force-Subscription check buttons,
the Pre-Subscription vs Post-Subscription menu split, direct one-tap trial
activation, and workspace rename.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.force_subscription import _membership_keyboard
from dastyar.bot.handlers.start import show_main_menu
from dastyar.bot.handlers.subscription import on_subscription_menu, on_trial_direct
from dastyar.bot.keyboards import platform_admin_menu, post_subscription_keyboard, pre_subscription_keyboard
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.enums import MembershipKind
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.services import subscription_service, workspace_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


async def _fsm_with_workspace(workspace_id: str, *, chat_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=chat_id, user_id=chat_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


# --- keyboard shape ---

def test_pre_subscription_menu_matches_the_spec_row_layout():
    kb = pre_subscription_keyboard("fa")
    rows = [[btn.text for btn in row] for row in kb.keyboard]
    assert rows[0] == [t("menu.pre_guide", "fa")]
    assert rows[1] == [t("menu.pre_intro", "fa")]
    assert rows[2] == [t("menu.pre_trial", "fa"), t("menu.pre_purchase", "fa")]  # paired, same row
    assert rows[3] == [t("menu.support", "fa")]
    assert rows[4] == [t("menu.channel", "fa")]
    assert rows[5] == [t("menu.settings", "fa")]


def test_post_subscription_panel_has_the_specified_items_in_order():
    kb = post_subscription_keyboard("fa")
    rows = [[btn.text for btn in r] for r in kb.keyboard]
    assert rows == [
        [t("menu.help", "fa")],
        [t("menu.channels", "fa"), t("menu.default_channels", "fa")],
        [t("menu.admins", "fa"), t("menu.post_credit_status", "fa")],
        [t("menu.support", "fa"), t("menu.channel", "fa"), t("menu.reports", "fa")],
        [t("menu.internal_messengers", "fa"), t("menu.settings", "fa")],
    ]


@pytest.mark.asyncio
async def test_show_main_menu_switches_keyboard_when_subscription_activates(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6101, name="WS")
    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = TgMessage(message_id=1, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"))

    await show_main_menu(message, session, state)
    kb = answer_mock.call_args.kwargs["reply_markup"]
    assert t("menu.pre_guide", "fa") in {btn.text for row in kb.keyboard for btn in row}

    await subscription_service.ensure_default_plans(session)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    await show_main_menu(message, session, state)
    kb = answer_mock.call_args.kwargs["reply_markup"]
    assert t("menu.post_credit_status", "fa") in {btn.text for row in kb.keyboard for btn in row}
    assert t("menu.pre_guide", "fa") not in {btn.text for row in kb.keyboard for btn in row}


# --- force subscription: one check button per pending channel ---

def test_membership_keyboard_has_a_check_button_under_each_channel():
    pending = [
        MandatoryMembership(kind=MembershipKind.CHANNEL, display_title="A", chat_id="@a", invite_link="https://t.me/a"),
        MandatoryMembership(kind=MembershipKind.CHANNEL, display_title="B", chat_id="@b", invite_link="https://t.me/b"),
    ]
    kb = _membership_keyboard(pending, "fa")
    check_rows = [row for row in kb.inline_keyboard if row[0].text == t("fsub.check_button", "fa")]
    assert len(check_rows) == 2  # one directly under each join button, not one combined button at the bottom
    join_rows = [row for row in kb.inline_keyboard if row[0].callback_data is None and row[0].url]
    assert len(join_rows) == 2


# --- direct trial activation ---

@pytest.mark.asyncio
async def test_trial_button_activates_instantly_and_shows_post_subscription_panel(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6102, name="WS")
    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = TgMessage(message_id=1, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"))

    await on_trial_direct(message, session, state)

    assert await subscription_service.workspace_has_active_subscription(session, workspace.id)
    # the second (final) answer call is show_main_menu's — must be the post-subscription panel
    last_kb = answer_mock.call_args.kwargs["reply_markup"]
    assert t("menu.post_credit_status", "fa") in {btn.text for row in last_kb.keyboard for btn in row}


@pytest.mark.asyncio
async def test_trial_button_reports_already_used_without_crashing(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6103, name="WS")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = TgMessage(message_id=1, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"))

    await on_trial_direct(message, session, state)

    answer_mock.assert_awaited_once()
    assert answer_mock.call_args.args[0] == t("sub.free_trial_already_used", "fa")
    # a back button (to the main menu) is required here — this is a dead
    # end for a Pre-Subscription user otherwise, reached before any
    # purchase has happened.
    kb = answer_mock.call_args.kwargs["reply_markup"]
    assert kb is not None
    assert any(btn.callback_data == "menu:home" for row in kb.inline_keyboard for btn in row)


@pytest.mark.asyncio
async def test_trial_button_reports_plan_at_capacity_without_crashing(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    free_plan = await subscription_service.get_free_trial_plan(session)
    await subscription_service.update_plan_max_subscribers(session, free_plan, 1)
    # Fill the one slot with a different workspace first.
    other_ws, other_owner = await make_workspace_with_owner(session, telegram_user_id=6199, name="OTHER")
    await subscription_service.activate_free_trial(session, workspace_id=other_ws.id, user_id=other_owner.id)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6105, name="WS")
    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = TgMessage(message_id=1, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"))

    await on_trial_direct(message, session, state)

    assert not await subscription_service.workspace_has_active_subscription(session, workspace.id)
    assert answer_mock.call_args.args[0] == t("sub.plan_capacity_reached", "fa")


@pytest.mark.asyncio
async def test_purchase_plan_list_never_lists_the_free_trial_plan(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6104, name="WS")
    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = TgMessage(message_id=1, date=0, chat=Chat(id=owner.telegram_user_id, type="private"), from_user=TgUser(id=owner.telegram_user_id, is_bot=False, first_name="T"))

    await on_subscription_menu(message, session, state)

    kb = answer_mock.call_args.kwargs["reply_markup"]
    callback_datas = [btn.callback_data for row in kb.inline_keyboard for btn in row]
    free_plan = await subscription_service.get_free_trial_plan(session)
    assert f"sub:plan:{free_plan.id}" not in callback_datas


# --- platform admin: always reachable on /start, workspace or not ---

@pytest.mark.asyncio
async def test_platform_admin_gets_the_panel_on_start_even_with_no_workspace(session, monkeypatch):
    """Regression: a guaranteed Platform Admin who never created a
    Workspace used to only get a plain-text "/admin" hint on /start, with
    no keyboard at all — they had to type the command by hand. Now
    show_main_menu opens the panel directly (still through the real 2FA
    gate, since it reuses open_admin_panel itself).
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin_user = await make_platform_admin(session, telegram_user_id=6301)

    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=admin_user.telegram_user_id, user_id=admin_user.telegram_user_id))
    message = TgMessage(
        message_id=1, date=0, chat=Chat(id=admin_user.telegram_user_id, type="private"),
        from_user=TgUser(id=admin_user.telegram_user_id, is_bot=False, first_name="Admin"),
    )

    await show_main_menu(message, session, fsm)

    texts = [call.args[0] if call.args else None for call in answer_mock.await_args_list]
    assert t("menu.platform_admin_hint", "fa") in texts
    assert t("padmin.title", "fa") in texts  # open_admin_panel's own reply
    panel_kb = next(call.kwargs["reply_markup"] for call in answer_mock.await_args_list if call.kwargs.get("reply_markup") is not None)
    assert {btn.text for row in panel_kb.keyboard for btn in row} == {
        btn.text for row in platform_admin_menu("fa").keyboard for btn in row
    }


# --- workspace rename ---

@pytest.mark.asyncio
async def test_owner_can_rename_their_own_workspace(session):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6105, name="Old Name")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    renamed = await workspace_service.rename_workspace(session, ctx, name="New Name")

    assert renamed.name == "New Name"


@pytest.mark.asyncio
async def test_renaming_one_workspace_never_touches_another(session):
    """Negative/tenant-isolation check (section 65): ctx_a can only ever
    rename workspace_a — resolve_tenant_context refuses to build a context
    for a workspace the caller isn't a member of, so there's no forged-id
    path into rename_workspace at all.
    """
    workspace_a, user_a = await make_workspace_with_owner(session, telegram_user_id=6106, name="A")
    workspace_b, user_b = await make_workspace_with_owner(session, telegram_user_id=6107, name="B")
    ctx_a = await resolve_tenant_context(session, user_a.telegram_user_id, workspace_a.id)

    await workspace_service.rename_workspace(session, ctx_a, name="A renamed")

    from sqlalchemy import select

    from dastyar.models.platform import Workspace

    ws_b = (await session.execute(select(Workspace).where(Workspace.id == workspace_b.id))).scalar_one()
    assert ws_b.name == "B"  # untouched
