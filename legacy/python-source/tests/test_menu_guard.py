"""Unit-level checks for `bail_if_menu_button` itself, complementing the
full-Dispatcher routing test in test_menu_guard_routing.py.
"""

import pytest
from aiogram.dispatcher.event.bases import SkipHandler

from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.i18n import t


class _FakeState:
    def __init__(self):
        self.cleared = False

    async def clear(self):
        self.cleared = True


class _FakeMessage:
    def __init__(self, text):
        self.text = text


async def test_bails_and_clears_state_for_a_menu_button_in_any_language():
    for lang in ("fa", "ar", "en"):
        state = _FakeState()
        message = _FakeMessage(t("menu.reports", lang))
        with pytest.raises(SkipHandler):
            await bail_if_menu_button(message, state)
        assert state.cleared is True


async def test_bails_for_a_slash_command_even_though_its_not_a_menu_button():
    """Regression: a user stuck mid-flow in a wizard (e.g. Platform Admin's
    "add mandatory membership" title prompt) sent "/start" to escape — it
    isn't a menu button, so the old check let it through as literal input
    to the wizard, silently swallowing the /start.
    """
    state = _FakeState()
    message = _FakeMessage("/start")
    with pytest.raises(SkipHandler):
        await bail_if_menu_button(message, state)
    assert state.cleared is True


async def test_bails_for_a_platform_admin_menu_button_too():
    """The Platform Admin panel became a persistent Reply Keyboard
    (padmin.menu.* keys), same as the Workspace main menu — it needs the
    exact same stuck-wizard escape hatch, or tapping e.g. "👤 Users" while
    mid-flow in an unrelated prompt would get swallowed as free-form input.
    """
    for lang in ("fa", "ar", "en"):
        state = _FakeState()
        message = _FakeMessage(t("padmin.menu.users", lang))
        with pytest.raises(SkipHandler):
            await bail_if_menu_button(message, state)
        assert state.cleared is True


async def test_does_nothing_for_ordinary_text():
    state = _FakeState()
    message = _FakeMessage("این یک خبر واقعی است")

    result = await bail_if_menu_button(message, state)

    assert result is False
    assert state.cleared is False


async def test_does_nothing_for_a_message_with_no_text():
    state = _FakeState()
    message = _FakeMessage(None)

    result = await bail_if_menu_button(message, state)

    assert result is False
    assert state.cleared is False
