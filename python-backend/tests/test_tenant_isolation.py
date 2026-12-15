"""Section 65's headline requirement: a Workspace must never be able to
view or modify another Workspace's data. Every case here simulates an
attacker who knows (or guesses) another workspace's row id and tries to
use it through the normal service layer — never through a bypassed query.
"""

import pytest

from dastyar.core.exceptions import NotAuthenticated, NotFound
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import ContentType
from dastyar.services import template_service, workspace_service
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_workspace_a_cannot_see_workspace_b_channels(session):
    workspace_a, user_a = await make_workspace_with_owner(session, telegram_user_id=1001, name="A")
    workspace_b, user_b = await make_workspace_with_owner(session, telegram_user_id=1002, name="B")

    ctx_a = await resolve_tenant_context(session, user_a.telegram_user_id, workspace_a.id)
    ctx_b = await resolve_tenant_context(session, user_b.telegram_user_id, workspace_b.id)

    await workspace_service.create_channel(session, ctx_b, name="B channel", chat_id="-100b")
    await workspace_service.create_channel(session, ctx_a, name="A channel", chat_id="-100a")

    a_channels = await workspace_service.list_channels(session, ctx_a)
    assert [c.name for c in a_channels] == ["A channel"]


@pytest.mark.asyncio
async def test_cannot_remove_another_workspaces_channel(session):
    workspace_a, user_a = await make_workspace_with_owner(session, telegram_user_id=2001, name="A")
    workspace_b, user_b = await make_workspace_with_owner(session, telegram_user_id=2002, name="B")

    ctx_a = await resolve_tenant_context(session, user_a.telegram_user_id, workspace_a.id)
    ctx_b = await resolve_tenant_context(session, user_b.telegram_user_id, workspace_b.id)

    channel_b = await workspace_service.create_channel(session, ctx_b, name="B channel", chat_id="-100b")

    with pytest.raises(NotFound):
        await workspace_service.remove_channel(session, ctx_a, channel_b.id)

    # still there, untouched
    remaining = await workspace_service.list_channels(session, ctx_b)
    assert len(remaining) == 1


@pytest.mark.asyncio
async def test_cannot_read_another_workspaces_template(session):
    workspace_a, user_a = await make_workspace_with_owner(session, telegram_user_id=3001, name="A")
    workspace_b, user_b = await make_workspace_with_owner(session, telegram_user_id=3002, name="B")

    ctx_a = await resolve_tenant_context(session, user_a.telegram_user_id, workspace_a.id)
    ctx_b = await resolve_tenant_context(session, user_b.telegram_user_id, workspace_b.id)

    template_b = await template_service.create_template(session, ctx_b, name="secret template", content_type=ContentType.TEXT)

    with pytest.raises(NotFound):
        await template_service.get_template(session, ctx_a, template_b.id)


@pytest.mark.asyncio
async def test_user_cannot_resolve_context_for_a_workspace_they_do_not_belong_to(session):
    workspace_a, user_a = await make_workspace_with_owner(session, telegram_user_id=4001, name="A")
    workspace_b, _user_b = await make_workspace_with_owner(session, telegram_user_id=4002, name="B")

    with pytest.raises(NotAuthenticated):
        await resolve_tenant_context(session, user_a.telegram_user_id, workspace_b.id)
