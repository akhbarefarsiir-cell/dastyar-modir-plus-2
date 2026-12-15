""""🔄 پیام‌رسان‌های داخلی" — its own main-menu entry (moved out of
"⚙️ تنظیمات" per the redesign ask, since it's a distinct on/off switch a
Workspace decides about, not a general workspace setting) listing one
toggle button per internal messenger module (Rubika/Bale/Eitaa). Turning
one on here is what makes `bot/handlers/channel_settings.py`'s matching
per-channel "🔄 اتصال به ..." button reachable at all
(`module_service.require_module_enabled`); it does not itself link any
channel to anything.
"""

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply, require_active_subscription, resolve_active_context
from dastyar.i18n import all_variants, t
from dastyar.models.telegram_bale import MODULE_KEY as BALE_MODULE_KEY
from dastyar.models.telegram_eitaa import MODULE_KEY as EITAA_MODULE_KEY
from dastyar.models.telegram_igap import MODULE_KEY as IGAP_MODULE_KEY
from dastyar.models.telegram_rubika import MODULE_KEY as RUBIKA_MODULE_KEY
from dastyar.models.telegram_soroush import MODULE_KEY as SOROUSH_MODULE_KEY
from dastyar.models.transfer import FEATURE_KEY as TRANSFER_FEATURE_KEY
from dastyar.services import feature_flag_service, module_service, subscription_service

router = Router(name="internal_messengers")

# (module_key, feature_flag_key, enabled_label_key, disabled_label_key, toggle_callback)
_MESSENGER_MODULES = [
    (RUBIKA_MODULE_KEY, "telegram_rubika_enabled", "settings.enable_rubika", "settings.disable_rubika", "intmsg:toggle_rubika"),
    (BALE_MODULE_KEY, "telegram_bale_enabled", "settings.enable_bale", "settings.disable_bale", "intmsg:toggle_bale"),
    (EITAA_MODULE_KEY, "telegram_eitaa_enabled", "settings.enable_eitaa", "settings.disable_eitaa", "intmsg:toggle_eitaa"),
    (SOROUSH_MODULE_KEY, "telegram_soroush_enabled", "settings.enable_soroush", "settings.disable_soroush", "intmsg:toggle_soroush"),
    (IGAP_MODULE_KEY, "telegram_igap_enabled", "settings.enable_igap", "settings.disable_igap", "intmsg:toggle_igap"),
]


async def on_messengers_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_active_subscription(event, session, ctx, message_key="intmsg.need_subscription"):
        return

    rows = []
    for module_key, feature_key, enabled_label_key, disabled_label_key, toggle_cb in _MESSENGER_MODULES:
        if not await feature_flag_service.is_feature_enabled(session, feature_key):
            continue
        enabled = await module_service.is_module_enabled(session, ctx.workspace_id, module_key)
        label = t(disabled_label_key, ctx.language) if enabled else t(enabled_label_key, ctx.language)
        rows.append([InlineKeyboardButton(text=label, callback_data=toggle_cb)])
    if await feature_flag_service.is_feature_enabled(session, TRANSFER_FEATURE_KEY):
        rows.append([InlineKeyboardButton(text=t("tb.menu_button", ctx.language), callback_data="tb:list")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:home")])
    await reply(event, f"{t('intmsg.title', ctx.language)}\n\n{t('intmsg.explainer', ctx.language)}", reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


router.callback_query(lambda c: c.data == "menu:internal_messengers")(on_messengers_menu)
router.message(F.text.in_(all_variants("menu.internal_messengers")))(on_messengers_menu)


async def _toggle_messenger_module(callback: CallbackQuery, session: AsyncSession, state: FSMContext, module_key: str) -> None:
    ctx = await resolve_active_context(session, callback, state)
    ctx.require_permission("workspace.settings")
    if not await require_active_subscription(callback, session, ctx, message_key="intmsg.need_subscription"):
        return
    currently_enabled = await module_service.is_module_enabled(session, ctx.workspace_id, module_key)
    await module_service.set_module_enabled(session, ctx.workspace_id, module_key, not currently_enabled)
    await callback.answer(t("common.done", ctx.language))
    await on_messengers_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "intmsg:toggle_rubika")
async def on_toggle_rubika(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _toggle_messenger_module(callback, session, state, RUBIKA_MODULE_KEY)


@router.callback_query(lambda c: c.data == "intmsg:toggle_bale")
async def on_toggle_bale(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _toggle_messenger_module(callback, session, state, BALE_MODULE_KEY)


@router.callback_query(lambda c: c.data == "intmsg:toggle_eitaa")
async def on_toggle_eitaa(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _toggle_messenger_module(callback, session, state, EITAA_MODULE_KEY)


@router.callback_query(lambda c: c.data == "intmsg:toggle_soroush")
async def on_toggle_soroush(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _toggle_messenger_module(callback, session, state, SOROUSH_MODULE_KEY)


@router.callback_query(lambda c: c.data == "intmsg:toggle_igap")
async def on_toggle_igap(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _toggle_messenger_module(callback, session, state, IGAP_MODULE_KEY)
