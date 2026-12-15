from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, require_active_subscription, require_section_enabled, reply, resolve_active_context
from dastyar.bot.keyboards import back_button
from dastyar.i18n import all_variants, t
from dastyar.services import publishing_service

router = Router(name="queue_reports")

_STATUS_EMOJI = {
    "PENDING": "⏳", "PROCESSING": "⚙️", "PUBLISHED": "✅", "FAILED": "❌", "RETRYING": "🔁", "DEAD": "☠️",
}


async def on_queue(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "queue_reports"):
        return
    if not await require_active_subscription(event, session, ctx, message_key="reports.need_subscription"):
        return
    jobs = (await publishing_service.list_jobs(session, ctx))[:20]
    if not jobs:
        await reply(event, t("queue.empty", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    lines = [
        f"{_STATUS_EMOJI.get(j.status.value, '•')} {t(f'job_status.{j.status.value}', ctx.language)} — {t(f'schedule_mode.{j.schedule_mode.value}', ctx.language)} — {j.id[:8]}"
        for j in jobs
    ]
    await reply(event, t("queue.title", ctx.language) + "\n\n" + "\n".join(lines), reply_markup=back_button(lang=ctx.language))


router.callback_query(lambda c: c.data == "menu:queue")(on_queue)
router.message(F.text.in_(all_variants("menu.queue")))(on_queue)


async def on_reports(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "queue_reports"):
        return
    if not await require_active_subscription(event, session, ctx, message_key="reports.need_subscription"):
        return
    jobs = await publishing_service.list_jobs(session, ctx)
    counts: dict[str, int] = {}
    for j in jobs:
        counts[j.status.value] = counts.get(j.status.value, 0) + 1
    lines = [f"{_STATUS_EMOJI.get(status, '•')} {t(f'job_status.{status}', ctx.language)}: {count}" for status, count in counts.items()] or [t("reports.no_data", ctx.language)]
    keyboard = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("pubmsg.open_list_button", ctx.language), callback_data="pubmsg:list")],
        [InlineKeyboardButton(text=t("pubmsg.report_button", ctx.language), callback_data="pubmsg:report_start")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:home")],
    ])
    await reply(event, t("reports.title", ctx.language) + "\n\n" + "\n".join(lines), reply_markup=keyboard)


router.callback_query(lambda c: c.data == "menu:reports")(on_reports)
router.message(F.text.in_(all_variants("menu.reports")))(on_reports)
