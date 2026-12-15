from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.i18n import all_variants, t
from dastyar.models.module import Feature
from dastyar.services import feature_flag_service

router = Router(name="platform_admin_modules")


def _features_keyboard(features: list[Feature], lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=f"{'✅' if f.enabled else '⛔️'} {f.key}", callback_data=f"padmin:feature_toggle:{f.key}")] for f in features]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_modules_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("platform.features")
    features = list((await session.execute(select(Feature))).scalars().all())
    await reply(event, t("padmin.modules_title", ctx.language), reply_markup=_features_keyboard(features, ctx.language))


router.callback_query(lambda c: c.data == "padmin:modules")(on_modules_menu)
router.message(F.text.in_(all_variants("padmin.menu.modules")))(on_modules_menu)


@router.callback_query(lambda c: c.data.startswith("padmin:feature_toggle:"))
async def on_feature_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.features")
    current = await feature_flag_service.is_feature_enabled(session, key)
    await feature_flag_service.set_feature_enabled(session, key, not current)
    await callback.answer(t("padmin.feature_toggled", ctx.language))
    features = list((await session.execute(select(Feature))).scalars().all())
    await callback.message.edit_reply_markup(reply_markup=_features_keyboard(features, ctx.language))
