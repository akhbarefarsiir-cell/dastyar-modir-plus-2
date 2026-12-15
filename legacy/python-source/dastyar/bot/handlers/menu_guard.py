"""Shared guard so a main-menu Reply Keyboard button always navigates,
even when the user is mid-flow in some other handler's FSM state.

aiogram stops at the first router whose filters match a message. A
state-scoped "whatever text arrives is the answer to my prompt" handler
(e.g. direct_content's `waiting_content`) has no text filter at all, so it
matches *any* message while that state is active — including a main-menu
button press. Reported case: clicking "🔄 Telegram → Rubika" while stuck
mid-flow in the publish-content wizard got swallowed as if the button's
own text were new content to publish, showing the "confirm publish?"
prompt instead of opening the Rubika settings.

Every state handler that accepts free-form text/media as *the* answer
should call `bail_if_menu_button` first. It raises `SkipHandler` when the
message is actually a menu button, which makes aiogram keep looking —
handing the message to whichever router actually owns that button —
instead of consuming it as input for the wizard the user was trying to
leave.

Also bails on any slash command (e.g. "/start"), not just menu button
text — a real reported case: a Platform Admin stuck mid-flow in the
"add mandatory membership" wizard sent "/start" to escape, and since
"/start" isn't a menu button, it was swallowed as the wizard's next
literal input (the membership title) instead of ever reaching
`start.py`'s CommandStart() handler. A command must always win over
whatever wizard state happens to be active.
"""

from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.fsm.context import FSMContext
from aiogram.types import Message

from dastyar.i18n.translations import TRANSLATIONS

_menu_button_texts_cache: frozenset[str] | None = None


def _menu_button_texts() -> frozenset[str]:
    global _menu_button_texts_cache
    if _menu_button_texts_cache is None:
        _menu_button_texts_cache = frozenset(
            text
            for key, variants in TRANSLATIONS.items()
            if key.startswith("menu.") or key.startswith("padmin.menu.")
            for text in variants.values()
        )
    return _menu_button_texts_cache


async def bail_if_menu_button(message: Message, state: FSMContext) -> bool:
    """Returns True (after clearing state and raising `SkipHandler`) if
    `message` is actually a main-menu button press or a slash command,
    rather than input for the current wizard state. Callers just need
    `await bail_if_menu_button(message, state)` at the top of the handler
    — the `SkipHandler` exception unwinds the rest of the function for
    them.
    """
    if message.text and (message.text.startswith("/") or message.text in _menu_button_texts()):
        await state.clear()
        raise SkipHandler
    return False
