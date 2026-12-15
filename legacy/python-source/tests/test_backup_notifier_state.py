import datetime

import pytest

from dastyar.backup_notifier.state import NotifierState


def test_quorum_is_not_reached_until_both_admins_registered(tmp_path):
    state = NotifierState(tmp_path / "state.json")
    assert not state.quorum_reached(2)


@pytest.mark.asyncio
async def test_registering_both_admins_reaches_quorum(tmp_path):
    state = NotifierState(tmp_path / "state.json")
    assert await state.register(72298130, chat_id=72298130) is True
    assert not state.quorum_reached(2)

    assert await state.register(6429828952, chat_id=6429828952) is True
    assert state.quorum_reached(2)
    assert sorted(state.active_chat_ids()) == sorted([72298130, 6429828952])


@pytest.mark.asyncio
async def test_registering_the_same_admin_twice_is_a_no_op(tmp_path):
    state = NotifierState(tmp_path / "state.json")
    assert await state.register(72298130, chat_id=72298130) is True
    first_started_at = state.subscribers[72298130].started_at

    assert await state.register(72298130, chat_id=999) is False
    assert state.subscribers[72298130].started_at == first_started_at
    assert state.subscribers[72298130].chat_id == 72298130  # unchanged, not overwritten by the repeat /start


@pytest.mark.asyncio
async def test_state_persists_across_reload(tmp_path):
    path = tmp_path / "state.json"
    state = NotifierState(path)
    await state.register(72298130, chat_id=72298130)
    await state.mark_sent(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))

    reloaded = NotifierState(path)
    assert reloaded.quorum_reached(1)
    assert reloaded.last_sent_at == datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)


@pytest.mark.asyncio
async def test_is_due_before_first_send_and_after_interval_elapses(tmp_path):
    state = NotifierState(tmp_path / "state.json")
    assert state.is_due(datetime.timedelta(hours=12))  # never sent -> always due

    await state.mark_sent(datetime.datetime.now(datetime.timezone.utc))
    assert not state.is_due(datetime.timedelta(hours=12))

    long_ago = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=13)
    await state.mark_sent(long_ago)
    assert state.is_due(datetime.timedelta(hours=12))
