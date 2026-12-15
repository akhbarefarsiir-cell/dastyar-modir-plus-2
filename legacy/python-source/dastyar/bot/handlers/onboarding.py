"""Pre-Subscription menu's two informational entries: "📘 آموزش راه‌اندازی
ربات" (how to get a subscription — nothing else) and "🤖 معرفی ربات" (what
the bot can do, once you have one). Deliberately separate from
`handlers/help.py`'s full "📖 آموزش کار با ربات" post-subscription guide —
this content only covers getting started, per the onboarding funnel spec.
"""

from aiogram import F, Router
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, ensure_user, reply
from dastyar.i18n import all_variants, t

router = Router(name="onboarding")

_INTRO_TOPICS = ["channels", "publish", "instagram", "rubika"]


async def on_guide(event: BotEvent, session: AsyncSession) -> None:
    user = await ensure_user(session, event)
    lang = user.language.value
    await reply(event, f"<b>{t('onboarding.guide_title', lang)}</b>\n\n{t('onboarding.guide_body', lang)}", parse_mode="HTML")


router.callback_query(lambda c: c.data == "menu:pre_guide")(on_guide)
router.message(F.text.in_(all_variants("menu.pre_guide")))(on_guide)


def _intro_keyboard(lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=t(f"onboarding.intro_{key}_title", lang), callback_data=f"onb:intro:{key}")] for key in _INTRO_TOPICS]
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_intro(event: BotEvent, session: AsyncSession) -> None:
    user = await ensure_user(session, event)
    lang = user.language.value
    await reply(event, f"<b>{t('onboarding.intro_title', lang)}</b>\n\n{t('onboarding.intro_body', lang)}", reply_markup=_intro_keyboard(lang), parse_mode="HTML")


router.callback_query(lambda c: c.data == "menu:pre_intro")(on_intro)
router.message(F.text.in_(all_variants("menu.pre_intro")))(on_intro)


@router.callback_query(lambda c: c.data.startswith("onb:intro:"))
async def on_intro_topic(callback: CallbackQuery, session: AsyncSession) -> None:
    key = callback.data.split(":", 2)[2]
    if key not in _INTRO_TOPICS:
        await callback.answer(t("common.not_found", "fa"), show_alert=True)
        return
    user = await ensure_user(session, callback)
    lang = user.language.value
    title = t(f"onboarding.intro_{key}_title", lang)
    body = t(f"onboarding.intro_{key}_body", lang)
    await callback.message.answer(f"<b>{title}</b>\n\n{body}", parse_mode="HTML")
