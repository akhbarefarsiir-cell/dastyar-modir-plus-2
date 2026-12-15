import pytest

from dastyar.core.exceptions import PermissionDenied
from dastyar.core.tenant import resolve_tenant_context
from dastyar.services import workspace_service
from tests.conftest import make_workspace_member, make_workspace_with_owner


@pytest.mark.asyncio
async def test_viewer_role_cannot_create_channel(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=5001, name="WS")
    viewer_user = await make_workspace_member(session, workspace, telegram_user_id=5002, role_key="viewer")

    ctx = await resolve_tenant_context(session, viewer_user.telegram_user_id, workspace.id)
    with pytest.raises(PermissionDenied):
        await workspace_service.create_channel(session, ctx, name="x", chat_id="-100")


@pytest.mark.asyncio
async def test_owner_role_can_create_channel(session):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=5003, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="x", chat_id="-100")
    assert channel.workspace_id == workspace.id


@pytest.mark.asyncio
async def test_publisher_role_can_publish_but_not_manage_channels(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=5004, name="WS3")
    publisher = await make_workspace_member(session, workspace, telegram_user_id=5005, role_key="publisher")

    ctx = await resolve_tenant_context(session, publisher.telegram_user_id, workspace.id)
    assert ctx.has_permission("workspace.publish")
    assert not ctx.has_permission("workspace.channels")
    with pytest.raises(PermissionDenied):
        await workspace_service.create_channel(session, ctx, name="x", chat_id="-100")
