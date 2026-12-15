"""The Platform Admin panel's top-level menu (Dashboard/Users/Payments/...)
was inline buttons attached under a chat message; per direct request it now
renders exactly like the Workspace main menu — a persistent bottom Reply
Keyboard. These tests cover the three things that change under that: the
keyboard's own shape, that each section is reachable by both its old
callback_data AND the new button text, and that the escape hatch for a
stuck wizard state (menu_guard.py) covers the new buttons too.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import Command
from aiogram.fsm.state import State, StatesGroup
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import Chat, ReplyKeyboardMarkup, Update
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import start as start_module
from dastyar.bot.handlers.platform_admin import common as padmin_common
from dastyar.bot.handlers.platform_admin import users as padmin_users
from dastyar.bot.keyboards import platform_admin_menu
from dastyar.i18n import all_variants, t
from tests.test_platform_admin_panel import make_platform_admin

_FAKE_TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"


class _DummyWizard(StatesGroup):
    waiting_content = State()


def test_platform_admin_menu_is_a_persistent_reply_keyboard():
    for lang in ("fa", "ar", "en"):
        kb = platform_admin_menu(lang)
        assert isinstance(kb, ReplyKeyboardMarkup)
        assert kb.resize_keyboard is True
        assert kb.is_persistent is True

        texts = {btn.text for row in kb.keyboard for btn in row}
        for key in (
            "padmin.menu.dashboard", "padmin.menu.users", "padmin.menu.payments", "padmin.menu.plans",
            "padmin.menu.force_sub", "padmin.menu.monitoring", "padmin.menu.admins",
            "padmin.menu.security", "padmin.menu.exit",
        ):
            assert t(key, lang) in texts
        assert t("padmin.menu.modules", lang) not in texts


class _InjectSession:
    def __init__(self, session):
        self.session = session

    async def __call__(self, handler, event, data):
        data["session"] = self.session
        return await handler(event, data)


def _build_dispatcher(session, *, stuck_state=None) -> Dispatcher:
    """Mirrors bot/main.py's registration order: a router with a
    state-scoped catch-all (mimicking a stuck FSM wizard's own
    waiting-for-input handler) registered BEFORE the platform-admin
    router — exactly the ordering that reproduced the original
    menu-button-swallowed bug this session is applying the same fix to.
    """
    calls: list[str] = []

    stuck_router = Router(name="stuck_wizard_stub")

    @stuck_router.message(_DummyWizard.waiting_content)
    async def catch_all(message, state):
        from dastyar.bot.handlers.menu_guard import bail_if_menu_button
        await bail_if_menu_button(message, state)
        calls.append("stuck_wizard")

    admin_router = Router(name="admin_router_test")
    admin_router.message(Command("admin"))(padmin_common.open_admin_panel)
    admin_router.callback_query(lambda c: c.data == "padmin:users")(padmin_users.on_users)
    admin_router.message(F.text.in_(all_variants("padmin.menu.users")))(padmin_users.on_users)
    admin_router.message(F.text.in_(all_variants("padmin.menu.exit")))(start_module.on_exit_admin_panel)

    dispatcher = Dispatcher(storage=MemoryStorage())
    dispatcher.update.middleware(_InjectSession(session))
    dispatcher.include_router(stuck_router)
    dispatcher.include_router(admin_router)
    return dispatcher, calls


async def _feed_text(dispatcher: Dispatcher, bot: Bot, user_id: int, text: str) -> None:
    message = TgMessage(
        message_id=1, date=0, chat=Chat(id=user_id, type="private"),
        from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text,
    )
    await dispatcher.feed_update(bot, Update(update_id=1, message=message))


@pytest.fixture
async def bot(monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    instance = Bot(token=_FAKE_TOKEN)
    yield instance
    await instance.session.close()


@pytest.mark.asyncio
async def test_admin_command_sends_a_reply_keyboard_not_inline(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9201)
    dispatcher, _ = _build_dispatcher(session)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "/admin")

    TgMessage.answer.assert_awaited()
    _, kwargs = TgMessage.answer.call_args
    assert isinstance(kwargs.get("reply_markup"), ReplyKeyboardMarkup)


@pytest.mark.asyncio
async def test_menu_text_reaches_the_same_handler_as_the_old_callback(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9202)
    dispatcher, _ = _build_dispatcher(session)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, t("padmin.menu.users", "fa"))

    TgMessage.answer.assert_awaited()
    args, _ = TgMessage.answer.call_args
    assert args[0] == t("padmin.users_title", "fa")


@pytest.mark.asyncio
async def test_exit_button_routes_back_to_the_workspace_menu(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9205)
    dispatcher, _ = _build_dispatcher(session)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, t("padmin.menu.exit", "fa"))

    TgMessage.answer.assert_awaited()
    args, _ = TgMessage.answer.call_args
    # This admin has no Workspace yet -> show_main_menu's own
    # "create a workspace" prompt, proving routing reached start.py's
    # on_exit_admin_panel (and not, say, the admin panel again).
    assert args[0] == t("start.welcome_no_workspace", "fa")


@pytest.mark.asyncio
async def test_admin_menu_button_escapes_a_stuck_unrelated_wizard(session, bot):
    """Same bug class fixed earlier this session for the Workspace menu
    (bot/handlers/menu_guard.py) — a Platform Admin stuck mid-flow in some
    other prompt must still be able to tap "👤 Users" and land there, not
    have it swallowed as free text by the stuck state's catch-all handler.
    """
    admin_user = await make_platform_admin(session, telegram_user_id=9203)
    dispatcher, calls = _build_dispatcher(session)
    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=admin_user.telegram_user_id, user_id=admin_user.telegram_user_id)
    await fsm.set_state(_DummyWizard.waiting_content)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, t("padmin.menu.users", "fa"))

    assert calls == []  # never reached the stuck wizard's catch-all
    assert await fsm.get_state() is None  # bail_if_menu_button cleared it
    TgMessage.answer.assert_awaited()
    args, _ = TgMessage.answer.call_args
    assert args[0] == t("padmin.users_title", "fa")
