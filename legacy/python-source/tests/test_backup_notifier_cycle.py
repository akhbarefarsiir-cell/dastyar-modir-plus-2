import datetime
from unittest.mock import AsyncMock

import pytest

from dastyar.backup_notifier import cycle as cycle_module
from dastyar.backup_notifier.state import NotifierState


@pytest.fixture(autouse=True)
def _fast_git_log(monkeypatch):
    # get_recent_changes() shells out to `git`; keep these tests hermetic
    # and independent of the sandbox's own git history.
    monkeypatch.setattr("dastyar.backup_notifier.summary.get_recent_changes", lambda limit: [])


@pytest.fixture
def fake_project(tmp_path):
    project = tmp_path / "project"
    project.mkdir()
    (project / "README.md").write_text("# دستیار مدیر")
    return project


async def test_cycle_does_nothing_before_both_admins_have_started(fake_project, session_factory, monkeypatch):
    monkeypatch.setattr(cycle_module, "REPO_ROOT", fake_project)
    monkeypatch.setattr(cycle_module, "SessionLocal", session_factory)

    state = NotifierState(fake_project.parent / "state.json")
    await state.register(72298130, chat_id=72298130)  # only one of the two

    bot = AsyncMock()
    await cycle_module.run_cycle_once(bot, state, datetime.timedelta(hours=12))

    bot.send_document.assert_not_awaited()
    assert state.last_sent_at is None


async def test_cycle_sends_to_both_once_quorum_reached_and_marks_sent(fake_project, session_factory, monkeypatch):
    monkeypatch.setattr(cycle_module, "REPO_ROOT", fake_project)
    monkeypatch.setattr(cycle_module, "SessionLocal", session_factory)

    state = NotifierState(fake_project.parent / "state.json")
    await state.register(72298130, chat_id=111)
    await state.register(6429828952, chat_id=222)

    bot = AsyncMock()
    await cycle_module.run_cycle_once(bot, state, datetime.timedelta(hours=12))

    assert bot.send_document.await_count == 2
    sent_chat_ids = {call.args[0] for call in bot.send_document.await_args_list}
    assert sent_chat_ids == {111, 222}
    assert state.last_sent_at is not None


async def test_cycle_is_not_due_again_right_after_a_send(fake_project, session_factory, monkeypatch):
    monkeypatch.setattr(cycle_module, "REPO_ROOT", fake_project)
    monkeypatch.setattr(cycle_module, "SessionLocal", session_factory)

    state = NotifierState(fake_project.parent / "state.json")
    await state.register(72298130, chat_id=111)
    await state.register(6429828952, chat_id=222)

    bot = AsyncMock()
    interval = datetime.timedelta(hours=12)
    await cycle_module.run_cycle_once(bot, state, interval)
    await cycle_module.run_cycle_once(bot, state, interval)

    assert bot.send_document.await_count == 2  # not 4 — second call was a no-op


async def test_a_failure_sending_to_one_admin_does_not_block_the_other(fake_project, session_factory, monkeypatch):
    monkeypatch.setattr(cycle_module, "REPO_ROOT", fake_project)
    monkeypatch.setattr(cycle_module, "SessionLocal", session_factory)

    state = NotifierState(fake_project.parent / "state.json")
    await state.register(72298130, chat_id=111)
    await state.register(6429828952, chat_id=222)

    bot = AsyncMock()
    bot.send_document.side_effect = [Exception("blocked the bot"), None]

    await cycle_module.run_cycle_once(bot, state, datetime.timedelta(hours=12))

    assert bot.send_document.await_count == 2
    assert state.last_sent_at is not None  # at least one succeeded -> marked sent
