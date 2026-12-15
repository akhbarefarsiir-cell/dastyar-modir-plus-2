import datetime

import pytest
from sqlalchemy import select

from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.platform import Workspace
from dastyar.models.workspace import Channel
from dastyar.services import subscription_service, workspace_lifecycle_service, workspace_service
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_grace_period_starts_on_expiry_and_clears_on_new_subscription(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8001, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    subscription.expires_at = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=1)
    expired_ids = await subscription_service.expire_due_subscriptions(session)
    assert ctx.workspace_id in expired_ids

    await workspace_lifecycle_service.refresh_grace_period(session, ctx.workspace_id)
    ws = (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one()
    assert ws.grace_deadline is not None
    assert (ws.grace_deadline - datetime.datetime.now(datetime.timezone.utc)).days in (2, 3)

    # a new active subscription clears the countdown
    await subscription_service.admin_activate_manually(
        session, workspace_id=ctx.workspace_id,
        plan=next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic"),
        platform_admin_id="fake-admin-id",
    )
    await workspace_lifecycle_service.refresh_grace_period(session, ctx.workspace_id)
    await session.refresh(ws)
    assert ws.grace_deadline is None


@pytest.mark.asyncio
async def test_pending_coordination_request_exempts_from_grace_period(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8002, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    ws = (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one()
    ws.grace_deadline = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=1)
    await session.flush()

    await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="در حال هماهنگی")
    purged = await workspace_lifecycle_service.purge_overdue_workspaces(session)
    assert ctx.workspace_id not in purged
    await session.refresh(ws)
    assert ws.grace_deadline is None


@pytest.mark.asyncio
async def test_purge_deletes_workspace_and_its_data(session):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8003, name="WS3")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")

    ws = (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one()
    ws.grace_deadline = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=1)
    await session.flush()

    purged = await workspace_lifecycle_service.purge_overdue_workspaces(session)
    assert ctx.workspace_id in purged

    assert (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one_or_none() is None
    assert (await session.execute(select(Channel).where(Channel.workspace_id == ctx.workspace_id))).scalars().all() == []


@pytest.mark.asyncio
async def test_free_trial_stays_used_after_the_workspace_that_used_it_is_purged(session):
    """Regression: `purge_workspace` deletes every Subscription row the
    purged Workspace owned (including the free-trial one), which used to
    reset `has_used_free_trial(workspace_id)` back to False. A user could
    abandon their purged workspace, start a brand-new one, and get a second
    free trial for free. The one-time guard now lives on `User.free_trial_
    used_at` — Platform-level, untouched by any Workspace purge.
    """
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8004, name="WS4")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    subscription.expires_at = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=1)
    await subscription_service.expire_due_subscriptions(session)

    ws = (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one()
    ws.grace_deadline = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=1)
    await session.flush()
    purged = await workspace_lifecycle_service.purge_overdue_workspaces(session)
    assert ctx.workspace_id in purged

    new_workspace = await workspace_service.create_workspace_for_user(session, user=owner, name="WS4-again")
    new_ctx = await resolve_tenant_context(session, owner.telegram_user_id, new_workspace.id)
    assert not await subscription_service.has_used_free_trial(session, new_ctx.workspace_id)  # the new Workspace's own history is clean
    with pytest.raises(ValueError):
        await subscription_service.activate_free_trial(session, workspace_id=new_ctx.workspace_id, user_id=new_ctx.user_id)
