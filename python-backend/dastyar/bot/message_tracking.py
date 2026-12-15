"""Global "only the newest bot screen stays visible" behavior (redesign
spec: بعد از انجام عملیات جدید و نمایش پیام جدید، پیام قبلی ربات به‌صورت
خودکار حذف شود): once a new message the bot sends in a chat is delivered,
whatever bot message was previously showing there gets deleted.

Implemented ONCE, at the Bot API transport layer
(`aiogram`'s session request middleware — `bot.session.middleware`), not by
threading a "delete the old one" call through every individual handler's
`.answer()` call across the ~20 handler modules under `bot/handlers/`. Every
`message.answer()` / `callback.message.answer()` call in this codebase goes
through `aiogram.Bot`, which routes every API call through this same
middleware chain — registering it once in `bot/main.py` covers all of them
uniformly, and correctly.

Safety note this depends on: actual PUBLISHED content
(`workers/tasks.py::_send_content`, destined for a Workspace's own
Telegram channel) is sent through `dastyar/integrations/telegram_api.py`'s
own plain-aiohttp client — a deliberately separate HTTP path from
aiogram's `Bot`/`session`, so it never passes through this middleware at
all. If it did, publishing a new post to a channel would delete the
channel's own PREVIOUS post — this tracker only ever touches the bot's
own interactive UI conversation with one user in their private chat.
"""

import logging

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError
from aiogram.methods import TelegramMethod
from aiogram.methods.base import Response, TelegramType

logger = logging.getLogger(__name__)

# Telegram API methods that create a brand-new visible message in a chat.
# `editMessage*`/`answerCallbackQuery`/`deleteMessage` etc. are deliberately
# NOT here — an edit keeps the same message_id (nothing to replace), and a
# callback-query answer is a toast, not a real chat message.
_TRACKED_SEND_METHODS = {
    "sendMessage", "sendPhoto", "sendVideo", "sendVoice", "sendDocument",
    "sendAudio", "sendAnimation", "sendSticker", "sendMediaGroup",
}

# In-process only — resets on restart, meaning the very first message after
# a restart simply has nothing tracked to delete yet. A UI nicety, not
# business state, so this is an acceptable, low-severity blip rather than
# something that needs Redis-backed persistence across processes/restarts.
_last_message_id: dict[int, int] = {}


def _extract_message_id(result: TelegramType) -> int | None:
    if isinstance(result, list):  # sendMediaGroup returns list[Message]
        return result[-1].message_id if result else None
    return getattr(result, "message_id", None)


async def delete_previous_message_middleware(make_request, bot: Bot, method: TelegramMethod[TelegramType]) -> Response[TelegramType]:
    method_name = getattr(method, "__api_method__", None)
    chat_id = getattr(method, "chat_id", None)

    if method_name not in _TRACKED_SEND_METHODS or chat_id is None:
        return await make_request(bot, method)

    previous_message_id = _last_message_id.get(chat_id)
    result = await make_request(bot, method)

    new_message_id = _extract_message_id(result)
    if new_message_id is None:
        return result

    if previous_message_id is not None and previous_message_id != new_message_id:
        try:
            await bot.delete_message(chat_id, previous_message_id)
        except TelegramAPIError as exc:
            # Already deleted by the user, older than Telegram's 48h delete
            # window, or the bot was blocked meanwhile — never let cleanup
            # of an OLD message block delivery of the NEW one.
            logger.debug("could not delete previous message %s in chat %s: %s", previous_message_id, chat_id, exc)

    _last_message_id[chat_id] = new_message_id
    return result
