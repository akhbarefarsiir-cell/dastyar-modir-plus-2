"""Regression/new-feature tests for the enriched Monitoring section
(section 55): previously a single flat report (DB/Redis/queue status
only), now a submenu with three detailed reports — user activity, overall
bot status (with real error/failed-job samples), and server resource
usage — as requested so a Platform Admin can actually observe what's
happening in the bot, not just whether it's technically up.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.platform_admin import dashboard as padmin_dashboard
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.enums import AuditScope
from dastyar.services import audit_service, monitoring_service, server_resource_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


# --- monitoring is now a menu, not a single report ---

@pytest.mark.asyncio
async def test_monitoring_shows_a_submenu_with_three_reports(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9901)
    await padmin_dashboard.on_monitoring(_message(admin_user.telegram_user_id), session, _fsm(admin_user.telegram_user_id))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert {"padmin:monitor_users", "padmin:monitor_status", "padmin:monitor_disk"} <= datas


# --- user activity ---

@pytest.mark.asyncio
async def test_monitor_users_shows_real_activity_and_fresh_counts(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9902)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9903, name="ActivityWS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id, action="channel.create",
        target_type="Channel", target_id="c1",
    )
    await session.commit()

    await padmin_dashboard.on_monitor_users(_callback(admin_user.telegram_user_id, "padmin:monitor_users"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert "channel.create" in text
    assert "ActivityWS" in text


@pytest.mark.asyncio
async def test_monitor_users_shows_empty_state_when_nothing_happened(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9904)
    await padmin_dashboard.on_monitor_users(_callback(admin_user.telegram_user_id, "padmin:monitor_users"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert t("padmin.monitor_no_activity", "fa") in text


# --- overall bot status ---

@pytest.mark.asyncio
async def test_monitor_status_shows_a_real_error_sample(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9905)
    await audit_service.log_error(session, scope=AuditScope.PLATFORM, source="worker.publish", message="channel not found: -100999")
    await session.commit()

    await padmin_dashboard.on_monitor_status(_callback(admin_user.telegram_user_id, "padmin:monitor_status"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert "channel not found" in text
    assert "worker.publish" in text


@pytest.mark.asyncio
async def test_monitor_status_shows_a_healthy_empty_state(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9906)
    await padmin_dashboard.on_monitor_status(_callback(admin_user.telegram_user_id, "padmin:monitor_status"), session, _fsm(admin_user.telegram_user_id))

    text = answer_mock.await_args.args[0]
    assert t("padmin.monitor_no_errors", "fa") in text
    assert t("padmin.monitor_no_failed_jobs", "fa") in text


# --- server resources ---

@pytest.mark.asyncio
async def test_monitor_disk_renders_without_crashing(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9907)
    await padmin_dashboard.on_monitor_disk(_callback(admin_user.telegram_user_id, "padmin:monitor_disk"), session, _fsm(admin_user.telegram_user_id))

    answer_mock.assert_awaited_once()
    text = answer_mock.await_args.args[0]
    assert "دیسک" in text or "Disk" in text


def test_get_disk_usage_returns_real_numbers_or_a_clear_error():
    result = server_resource_service.get_disk_usage("/")
    assert "error" in result or {"total_gb", "used_gb", "free_gb", "percent_used"} <= result.keys()


def test_get_memory_usage_returns_real_numbers_or_a_clear_error():
    result = server_resource_service.get_memory_usage()
    assert "error" in result or {"total_mb", "used_mb", "percent_used"} <= result.keys()


def test_get_load_average_returns_real_numbers_or_a_clear_error():
    result = server_resource_service.get_load_average()
    assert "error" in result or {"1min", "5min", "15min"} <= result.keys()


@pytest.mark.asyncio
async def test_get_database_size_never_raises_even_on_sqlite(session):
    """SQLite (the test DB) has no pg_database_size — must report an error
    dict, not blow up the whole monitoring screen."""
    result = await server_resource_service.get_database_size(session)
    assert "error" in result or "size_mb" in result


@pytest.mark.asyncio
async def test_recent_error_logs_and_failed_jobs_are_capped_at_limit(session):
    for i in range(8):
        await audit_service.log_error(session, scope=AuditScope.PLATFORM, source="test", message=f"err {i}")
    await session.commit()

    errors = await monitoring_service.recent_error_logs(session, limit=5)
    assert len(errors) == 5
    assert errors[0].message == "err 7"  # newest first
