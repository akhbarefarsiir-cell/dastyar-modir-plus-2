"""Regression test for a real production crash: SQLite has no native
timezone-aware datetime type, so a `DateTime(timezone=True)` value comes
back **naive** the moment it's loaded by a genuinely fresh query — i.e. a
new session, exactly like the Bot's per-Update `SessionLocal()` pattern
(`bot/middlewares.py::DbSessionMiddleware` opens a brand new session on
every single Telegram update). Comparing that naive value against a fresh
`datetime.now(timezone.utc)` then raises `TypeError: can't subtract
offset-naive and offset-aware datetimes`.

The single-session `session` fixture used by every other test file never
reproduces this — SQLAlchemy's identity map returns the *same* in-memory
Python object (still aware) on a same-session re-query, masking the bug.
So this file deliberately opens a second, independent session against the
same in-memory DB (StaticPool keeps them on the same connection) to force
a real cross-session reload, matching what actually broke `/start` for a
real user on their second interaction: the first call created a
`MembershipVerification` row (no crash, checked_at was still None), and
every call after that — a fresh session each time — crashed forever on
the resulting naive `checked_at`.
"""

import datetime

import pytest
from sqlalchemy import select

from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import MembershipKind
from dastyar.models.force_subscription import MandatoryMembership, MembershipVerification
from dastyar.models.subscription import Subscription
from dastyar.services import force_subscription_service, subscription_service
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_force_sub_stale_check_survives_fresh_session_reload(session, session_factory, monkeypatch):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9501, name="WS")
    membership = await force_subscription_service.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Marketing", chat_id="@marketing", scope="ALL_USERS",
    )

    async def fake_get_chat_member(chat_id, user_id):
        return {"status": "member"}

    monkeypatch.setattr(force_subscription_service, "get_chat_member", fake_get_chat_member)

    # First check, same session as the row's creation — this always
    # worked, since checked_at starts out None (never stale-crashes).
    pending = await force_subscription_service.check_all(session, owner.id, owner.telegram_user_id, ["ALL_USERS"])
    assert pending == []
    await session.commit()

    # A brand new session, like the Bot gets on the *next* Telegram
    # update — this is where the real bug lived.
    async with session_factory() as fresh_session:
        row = (
            await fresh_session.execute(select(MembershipVerification).where(MembershipVerification.user_id == owner.id))
        ).scalar_one()
        assert row.checked_at.tzinfo is None  # confirms the SQLite round-trip quirk actually reproduced here

        # Must not raise TypeError: can't subtract offset-naive and offset-aware datetimes
        pending_again = await force_subscription_service.check_all(fresh_session, owner.id, owner.telegram_user_id, ["ALL_USERS"])
        assert pending_again == []


@pytest.mark.asyncio
async def test_subscription_renewal_survives_fresh_session_reload(session, session_factory):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9502, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    original_expiry = subscription.expires_at
    await session.commit()

    async with session_factory() as fresh_session:
        fresh_subscription = (
            await fresh_session.execute(select(Subscription).where(Subscription.id == subscription.id))
        ).scalar_one()
        assert fresh_subscription.expires_at.tzinfo is None  # same SQLite quirk

        plan = await subscription_service.get_free_trial_plan(fresh_session)
        # Must not raise TypeError — this is what a coordination-duration
        # extension or a renewal on an existing, previously-committed
        # subscription does under the hood.
        await subscription_service._activate_subscription(fresh_session, fresh_subscription, plan, override_duration_days=5)
        await fresh_session.commit()

    async with session_factory() as verify_session:
        reloaded = (
            await verify_session.execute(select(Subscription).where(Subscription.id == subscription.id))
        ).scalar_one()
        # Extended forward from the *existing future* expiry, not reset to now+5d.
        assert reloaded.expires_at.replace(tzinfo=datetime.timezone.utc) > original_expiry.replace(tzinfo=datetime.timezone.utc) + datetime.timedelta(days=4, hours=23)
