"""Owner rules every bot must have (skill `bot-standard`):
1) start/stop notice to platform admins (bot/lifecycle.py),
2) forced-join channels managed in the admin panel,
3) the 🗄 بکاپ و گزارش switch for the server's backup timer.
"""

import datetime
import json
from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, Update
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser
from sqlalchemy import select

from dastyar.bot import lifecycle
from dastyar.bot.handlers import force_subscription as fsub_handlers
from dastyar.bot.handlers.platform_admin import force_subscription as padmin_fsub
from dastyar.bot.handlers.platform_admin import report_backup as padmin_rb
from dastyar.bot.states import AddMandatoryMembership
from dastyar.core.exceptions import NotAuthenticated, PermissionDenied
from dastyar.i18n import t
from dastyar.models.audit import PlatformAuditLog
from dastyar.models.enums import MembershipKind
from dastyar.models.force_subscription import MandatoryMembership
from dastyar.services import feature_flag_service, report_backup_switch
from dastyar.services import force_subscription_service as fsub_service
from tests.test_platform_admin_panel import make_platform_admin

MANAGE_LINE = "برای مدیریت /start بزنید."


def _message(user_id: int, *, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


@pytest.fixture
def data_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(report_backup_switch, "data_dir", lambda: tmp_path)
    monkeypatch.setattr(lifecycle, "data_dir", lambda: tmp_path)
    return tmp_path


@pytest.fixture
def no_redis_probe(monkeypatch):
    monkeypatch.setattr(lifecycle.monitoring_service, "check_redis", AsyncMock(return_value={"status": "UP"}))


# ---------------------------------------------------------------- 1 lifecycle

def test_bot_name_comes_from_backup_json():
    name = json.loads((lifecycle.REPO_ROOT / "deploy" / "backup.json").read_text(encoding="utf-8"))["name_fa"]
    assert lifecycle.bot_name_fa() == name


@pytest.mark.asyncio
async def test_start_text_has_name_tools_fsub_backup_and_ends_with_manage_line(session, data_folder, no_redis_probe):
    await feature_flag_service.ensure_defaults(session)
    text = await lifecycle.started_text(session, unclean=False, now=datetime.datetime(2026, 3, 21, 8, 0, tzinfo=datetime.timezone.utc))
    lines = text.splitlines()

    assert lines[0] == f"✅ {lifecycle.bot_name_fa()} روشن شد."
    assert lines[-1] == MANAGE_LINE
    assert "🧾 گزارش راه‌اندازی — 1405/01/01 ساعت 11:30" in text
    assert t("lifecycle.tools_header", "fa") in lines
    assert any(line.startswith("• پایگاه داده ✅") for line in lines)
    assert any("RUBIKA_BOT_TOKEN" in line and "⚠️" in line for line in lines)  # real config, not a fixed list
    assert any(line.startswith("📢 عضویت اجباری:") for line in lines)
    assert any(line.startswith("🗄 بکاپ به @ai_gozaresh_bot: روشن (سرور وصل نشده)") for line in lines)
    assert "ناگهانی" not in text


@pytest.mark.asyncio
async def test_redis_down_is_reported_with_where_to_fix(session, data_folder, monkeypatch):
    monkeypatch.setattr(lifecycle.monitoring_service, "check_redis", AsyncMock(side_effect=ConnectionError("refused")))
    text = await lifecycle.started_text(session, unclean=False)
    assert any("Redis" in line and "⚠️" in line for line in text.splitlines())


@pytest.mark.asyncio
async def test_start_text_shows_channel_count_and_backup_off(session, data_folder, no_redis_probe):
    await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="A", chat_id="@a")
    await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="B", chat_id="@b")
    report_backup_switch.set_enabled(False, updated_by=1)
    (data_folder / report_backup_switch.STATUS_NAME).write_text(json.dumps({"ok": True, "last_sent_at": "2026-03-21T08:00:00+00:00"}), encoding="utf-8")

    text = await lifecycle.started_text(session, unclean=False)
    assert "📢 عضویت اجباری: 2 کانال" in text
    assert "🗄 بکاپ به @ai_gozaresh_bot: خاموش (آخرین بکاپ 1405/01/01 11:30)" in text


def test_marker_detects_an_unclean_stop(tmp_path):
    assert lifecycle.mark_running(tmp_path) is False
    assert lifecycle.mark_running(tmp_path) is True  # no clean stop in between
    lifecycle.mark_stopped(tmp_path)
    assert lifecycle.mark_running(tmp_path) is False


@pytest.mark.asyncio
async def test_unclean_marker_adds_the_warning_line(session, data_folder, no_redis_probe):
    text = await lifecycle.started_text(session, unclean=True)
    assert text.splitlines()[1] == t("lifecycle.unclean", "fa")


@pytest.mark.asyncio
async def test_notify_survives_a_failing_chat():
    bot = AsyncMock()
    bot.send_message.side_effect = [RuntimeError("bot was blocked by the user"), None]
    assert await lifecycle.notify(bot, [1, 2], "hi") == 1


@pytest.mark.asyncio
async def test_notify_times_out_a_slow_chat():
    import asyncio

    async def slow(*args, **kwargs):
        await asyncio.sleep(1)

    bot = AsyncMock()
    bot.send_message.side_effect = slow
    assert await lifecycle.notify(bot, [1], "hi", timeout=0.01) == 0


@pytest.mark.asyncio
async def test_announce_start_and_stop_go_to_platform_admins_only(session_factory, session, data_folder, no_redis_probe):
    admin = await make_platform_admin(session, telegram_user_id=9701)
    from dastyar.models.platform import User

    session.add(User(telegram_user_id=9702))  # an ordinary user: never notified
    await session.commit()
    bot = AsyncMock()

    await lifecycle.announce_start(bot, session_factory, data_folder)
    assert (data_folder / lifecycle.MARKER_NAME).exists()
    assert [c.args[0] for c in bot.send_message.await_args_list] == [admin.telegram_user_id]
    assert bot.send_message.await_args.args[1].endswith(MANAGE_LINE)

    bot.send_message.reset_mock()
    await lifecycle.announce_stop(bot, session_factory, data_folder)
    assert not (data_folder / lifecycle.MARKER_NAME).exists()
    assert bot.send_message.await_args.args[1].startswith(f"⏹ {lifecycle.bot_name_fa()} خاموش شد.")


@pytest.mark.asyncio
async def test_failing_send_never_breaks_start_or_stop(session_factory, session, data_folder, no_redis_probe):
    await make_platform_admin(session, telegram_user_id=9703)
    await session.commit()
    bot = AsyncMock()
    bot.send_message.side_effect = RuntimeError("network down")
    await lifecycle.announce_start(bot, session_factory, data_folder)
    await lifecycle.announce_stop(bot, session_factory, data_folder)


def test_only_the_bot_process_registers_the_notice():
    from aiogram import Dispatcher

    from dastyar.bot.main import register_lifecycle

    dispatcher = Dispatcher()
    before = len(dispatcher.startup.handlers), len(dispatcher.shutdown.handlers)
    register_lifecycle(dispatcher)
    # exactly one start and one stop notice per bot process
    assert (len(dispatcher.startup.handlers), len(dispatcher.shutdown.handlers)) == (before[0] + 1, before[1] + 1)


# ------------------------------------------------------- 2 forced-join panel

@pytest.mark.asyncio
async def test_add_channel_validates_live_and_saves_numeric_id_and_link(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9711)
    monkeypatch.setattr(fsub_service, "inspect_channel", AsyncMock(return_value={"chat_id": "-1001", "title": "News", "invite_link": "https://t.me/news"}))
    fsm = _fsm(admin.telegram_user_id)
    await fsm.set_state(AddMandatoryMembership.waiting_chat_id)
    await fsm.update_data(title="اخبار")

    await padmin_fsub.on_fsub_chat_id(_message(admin.telegram_user_id, text="https://t.me/news"), session, fsm)

    fsub_service.inspect_channel.assert_awaited_once_with("@news")
    row = (await session.execute(select(MandatoryMembership))).scalar_one()
    assert (row.chat_id, row.display_title, row.invite_link) == ("-1001", "اخبار", "https://t.me/news")
    assert await fsm.get_state() is None
    actions = (await session.execute(select(PlatformAuditLog.action))).scalars().all()
    assert "force_subscription.add" in actions


@pytest.mark.asyncio
async def test_add_channel_where_bot_is_not_admin_is_refused(session, monkeypatch):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    admin = await make_platform_admin(session, telegram_user_id=9712)

    async def not_admin(chat_ref):
        raise fsub_service.BotNotChannelAdmin("member")

    monkeypatch.setattr(fsub_service, "inspect_channel", not_admin)
    fsm = _fsm(admin.telegram_user_id)
    await fsm.set_state(AddMandatoryMembership.waiting_chat_id)
    await fsm.update_data(title="X")

    await padmin_fsub.on_fsub_chat_id(_message(admin.telegram_user_id, text="@x_channel"), session, fsm)

    assert (await session.execute(select(MandatoryMembership))).scalars().all() == []
    assert await fsm.get_state() == AddMandatoryMembership.waiting_chat_id  # can retry
    assert answer.await_args.args[0] == t("padmin.fsub_bot_not_admin", "fa", status="member")


@pytest.mark.asyncio
async def test_non_admin_cannot_open_or_edit_the_channel_list(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    with pytest.raises(NotAuthenticated):
        await padmin_fsub.on_force_sub_menu(_message(9713, text="🔒 عضویت اجباری"), session, _fsm(9713))
    with pytest.raises(NotAuthenticated):
        await padmin_fsub.on_fsub_feature_toggle(_callback(9713, "padmin:fsub_feature_toggle"), session, _fsm(9713))


@pytest.mark.asyncio
async def test_delete_asks_for_confirmation_first(session, monkeypatch):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    admin = await make_platform_admin(session, telegram_user_id=9714)
    membership = await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Del", chat_id="@del")
    fsm = _fsm(admin.telegram_user_id)

    await padmin_fsub.on_fsub_delete(_callback(admin.telegram_user_id, f"padmin:fsub_delete:{membership.id}"), session, fsm)
    assert (await session.execute(select(MandatoryMembership))).scalars().all() != []
    kb = answer.await_args.kwargs["reply_markup"]
    assert kb.inline_keyboard[0][0].callback_data == f"padmin:fsub_delyes:{membership.id}"
    assert len(kb.inline_keyboard[0][0].callback_data.encode()) <= 64

    await padmin_fsub.on_fsub_delete_confirmed(_callback(admin.telegram_user_id, f"padmin:fsub_delyes:{membership.id}"), session, fsm)
    assert (await session.execute(select(MandatoryMembership))).scalars().all() == []


@pytest.mark.asyncio
async def test_panel_switch_turns_the_whole_feature_off_and_on(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9715)
    await feature_flag_service.ensure_defaults(session)
    fsm = _fsm(admin.telegram_user_id)

    await padmin_fsub.on_fsub_feature_toggle(_callback(admin.telegram_user_id, "padmin:fsub_feature_toggle"), session, fsm)
    assert await feature_flag_service.is_feature_enabled(session, "force_subscription_enabled") is False
    await padmin_fsub.on_fsub_feature_toggle(_callback(admin.telegram_user_id, "padmin:fsub_feature_toggle"), session, fsm)
    assert await feature_flag_service.is_feature_enabled(session, "force_subscription_enabled") is True


@pytest.mark.asyncio
async def test_non_member_gets_join_buttons_and_i_joined(session, monkeypatch):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Pub", chat_id="@pub")

    async def left(chat_id, user_id):
        return {"status": "left"}

    monkeypatch.setattr(fsub_service, "get_chat_member", left)
    assert await fsub_handlers.enforce(session, _message(9716, text="/start")) is False
    buttons = [b for row in answer.await_args.kwargs["reply_markup"].inline_keyboard for b in row]
    assert any(b.url == "https://t.me/pub" for b in buttons)  # link derived from @username
    assert any(b.text == "✅ عضو شدم" and b.callback_data == "fsub:check" for b in buttons)


@pytest.mark.asyncio
async def test_i_joined_continues_the_original_action(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    await fsub_service.create_membership(session, kind=MembershipKind.CHANNEL, display_title="Pub", chat_id="@pub2")
    original = Update(update_id=7, message=_message(9717, text="⚙️ تنظیمات"))

    from dastyar.bot.middlewares import ForceSubscriptionMiddleware

    async def left(chat_id, user_id):
        return {"status": "left"}

    monkeypatch.setattr(fsub_service, "get_chat_member", left)
    handler = AsyncMock()
    await ForceSubscriptionMiddleware()(handler, original.message, {"session": session, "event_update": original})
    handler.assert_not_awaited()

    async def member(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(fsub_service, "get_chat_member", member)
    dispatcher = AsyncMock()
    bot = object()
    await fsub_handlers.on_check_membership(_callback(9717, "fsub:check"), session, _fsm(9717), bot=bot, dispatcher=dispatcher)
    dispatcher.feed_update.assert_awaited_once_with(bot, original)


# ------------------------------------------------------------ 3 backup switch

def test_switch_defaults_to_on_when_file_missing(tmp_path):
    assert report_backup_switch.read_switch(tmp_path)["enabled"] is True


def test_toggle_writes_the_contract_keys_atomically_and_keeps_send_now(tmp_path):
    report_backup_switch.request_send_now(updated_by=11, folder=tmp_path)
    sent = json.loads((tmp_path / report_backup_switch.SWITCH_NAME).read_text(encoding="utf-8"))["send_now"]

    report_backup_switch.set_enabled(False, updated_by=12, folder=tmp_path)
    data = json.loads((tmp_path / report_backup_switch.SWITCH_NAME).read_text(encoding="utf-8"))
    assert set(data) == {"enabled", "send_now", "updated_by", "updated_at"}
    assert data["enabled"] is False and data["send_now"] == sent and data["updated_by"] == 12
    assert [p.name for p in tmp_path.iterdir()] == [report_backup_switch.SWITCH_NAME]  # no temp file left


def test_send_now_writes_a_new_iso_time(tmp_path):
    data = report_backup_switch.request_send_now(updated_by=13, folder=tmp_path)
    assert datetime.datetime.fromisoformat(data["send_now"]).tzinfo is not None
    assert data["enabled"] is True


def test_status_line_missing_ok_and_error():
    assert "سرور هنوز به ربات گزارش وصل نشده" in padmin_rb.status_text("fa", None)
    assert report_backup_switch.HELP_PAGE in padmin_rb.status_text("fa", None)
    ok = padmin_rb.status_text("fa", {"ok": True, "last_sent_at": "2026-03-21T08:00:00+00:00", "last_reason_fa": "تغییر داده", "checked_at": "2026-03-21T08:00:00+00:00"})
    assert "1405/01/01 11:30" in ok and "تغییر داده" in ok
    err = padmin_rb.status_text("fa", {"ok": False, "error": "not sent: <timeout>", "checked_at": "2026-03-21T08:00:00+00:00"})
    assert "❌" in err and "&lt;timeout&gt;" in err


@pytest.mark.asyncio
async def test_superadmin_toggles_and_sends_now_from_the_panel(session, monkeypatch, data_folder):
    answer = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9721)
    fsm = _fsm(admin.telegram_user_id)

    await padmin_rb.on_report_backup_menu(_message(admin.telegram_user_id, text="🗄 بکاپ و گزارش"), session, fsm)
    kb = answer.await_args.kwargs["reply_markup"]
    assert kb.inline_keyboard[0][0].text == "✅ ارسال بکاپ و گزارش به @ai_gozaresh_bot"
    assert kb.inline_keyboard[1][0].text == "📤 ارسال بکاپ همین حالا"

    await padmin_rb.on_report_backup_toggle(_callback(admin.telegram_user_id, "padmin:rb_toggle"), session, fsm)
    assert report_backup_switch.read_switch()["enabled"] is False
    assert answer.await_args.kwargs["reply_markup"].inline_keyboard[0][0].text == "⬜ ارسال بکاپ و گزارش به @ai_gozaresh_bot"

    await padmin_rb.on_report_backup_send_now(_callback(admin.telegram_user_id, "padmin:rb_send_now"), session, fsm)
    switch = report_backup_switch.read_switch()
    assert switch["send_now"] and switch["enabled"] is False and switch["updated_by"] == admin.telegram_user_id
    actions = (await session.execute(select(PlatformAuditLog.action))).scalars().all()
    assert {"report_backup.toggle", "report_backup.send_now"} <= set(actions)


@pytest.mark.asyncio
async def test_non_superadmin_cannot_use_the_backup_switch(session, monkeypatch, data_folder):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    admin = await make_platform_admin(session, telegram_user_id=9722, role_key="administrator")
    fsm = _fsm(admin.telegram_user_id)
    with pytest.raises(PermissionDenied):
        await padmin_rb.on_report_backup_menu(_message(admin.telegram_user_id, text="🗄 بکاپ و گزارش"), session, fsm)
    with pytest.raises(PermissionDenied):
        await padmin_rb.on_report_backup_toggle(_callback(admin.telegram_user_id, "padmin:rb_toggle"), session, fsm)
    assert not (data_folder / report_backup_switch.SWITCH_NAME).exists()
    with pytest.raises(NotAuthenticated):
        await padmin_rb.on_report_backup_send_now(_callback(9723, "padmin:rb_send_now"), session, _fsm(9723))
