"""Reproduces and verifies the fix for a real reported bug: clicking a
main-menu Reply Keyboard button (e.g. "📊 گزارش‌ها") while stuck
mid-flow in an unrelated wizard got swallowed by that wizard's
state-scoped "any text is my answer" handler instead of reaching the
menu's own handler — aiogram stops at the first router whose filters
match, and a bare state filter matches any message. `bail_if_menu_button`
(menu_guard.py) fixes this by raising `SkipHandler`, which per aiogram's
own routing (`TelegramEventObserver.trigger` / `Router._propagate_event`)
makes the dispatcher keep looking in later routers instead of stopping.
This test exercises the *real* `aiogram.Dispatcher` routing engine, not
just the guard function in isolation, since the fix's correctness depends
on that routing behavior. Uses a standalone dummy wizard state — the bug
class is generic to any FSM wizard, not specific to a particular one.
"""

import pytest
from aiogram import Bot, Dispatcher, F, Router
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import Chat, Message, Update, User

from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.i18n import t

_FAKE_TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"


class _DummyWizard(StatesGroup):
    waiting_content = State()


def _build_dispatcher(calls: list):
    wizard_router = Router(name="wizard_stub")
    menu_router = Router(name="menu_stub")

    @wizard_router.message(_DummyWizard.waiting_content)
    async def catch_all_content(message: Message, state: FSMContext) -> None:
        await bail_if_menu_button(message, state)
        calls.append(("wizard", message.text))

    @menu_router.message(F.text == t("menu.reports", "fa"))
    async def reports_menu(message: Message, state: FSMContext) -> None:
        calls.append(("menu", message.text))

    dispatcher = Dispatcher(storage=MemoryStorage())
    # Registration order matters: the wizard's catch-all router must be
    # registered before the menu router — this is the exact ordering that
    # made the bug reproduce (a stuck-state wizard router ahead of the
    # menu button's own router in bot/main.py's chain).
    dispatcher.include_router(wizard_router)
    dispatcher.include_router(menu_router)
    return dispatcher


async def _feed_text(dispatcher: Dispatcher, bot: Bot, chat_id: int, user_id: int, text: str) -> None:
    message = Message(message_id=1, date=0, chat=Chat(id=chat_id, type="private"), from_user=User(id=user_id, is_bot=False, first_name="T"), text=text)
    await dispatcher.feed_update(bot, Update(update_id=1, message=message))


@pytest.fixture
async def bot():
    instance = Bot(token=_FAKE_TOKEN)
    yield instance
    await instance.session.close()


async def test_menu_button_reaches_menu_handler_despite_stuck_wizard_state(bot):
    calls: list = []
    dispatcher = _build_dispatcher(calls)

    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=1, user_id=1)
    await fsm.set_state(_DummyWizard.waiting_content)

    await _feed_text(dispatcher, bot, chat_id=1, user_id=1, text=t("menu.reports", "fa"))

    assert calls == [("menu", t("menu.reports", "fa"))]
    assert await fsm.get_state() is None  # bail_if_menu_button clears the stuck state


async def test_real_content_still_reaches_the_wizard_handler(bot):
    calls: list = []
    dispatcher = _build_dispatcher(calls)

    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=2, user_id=2)
    await fsm.set_state(_DummyWizard.waiting_content)

    await _feed_text(dispatcher, bot, chat_id=2, user_id=2, text="این یک خبر واقعی است")

    assert calls == [("wizard", "این یک خبر واقعی است")]


async def test_slash_command_reaches_its_own_handler_despite_stuck_wizard_state(bot):
    """Reproduces the real reported bug: a Platform Admin stuck in the
    "add mandatory membership" title prompt (any bare-state wizard, really)
    sent "/start" to escape and got the wizard's next prompt back instead
    — "/start" isn't a menu button, so the old bail_if_menu_button let it
    through as literal input, advancing the wizard one step instead of
    ever reaching /start's own handler.
    """
    wizard_router = Router(name="wizard_stub2")
    command_router = Router(name="command_stub")
    calls: list = []

    @wizard_router.message(_DummyWizard.waiting_content)
    async def catch_all_content(message: Message, state: FSMContext) -> None:
        await bail_if_menu_button(message, state)
        calls.append(("wizard", message.text))

    @command_router.message(F.text == "/start")
    async def start_handler(message: Message, state: FSMContext) -> None:
        calls.append(("start", message.text))

    dispatcher = Dispatcher(storage=MemoryStorage())
    dispatcher.include_router(wizard_router)
    dispatcher.include_router(command_router)

    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=3, user_id=3)
    await fsm.set_state(_DummyWizard.waiting_content)

    await _feed_text(dispatcher, bot, chat_id=3, user_id=3, text="/start")

    assert calls == [("start", "/start")]
    assert await fsm.get_state() is None
