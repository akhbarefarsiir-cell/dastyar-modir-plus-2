"""Regression test for a real production bug: `platform_admin/users.py`
defines a fully working `router`, but it was never passed to
`dispatcher.include_router(...)` in `bot/main.py`. Every handler in that
file was completely unreachable through the real bot — a Telegram update
for "👤 کاربران" fell all the way through to `auto_publish`'s ambient
catch-all handler (registered last, no filter at all) and showed a
"you haven't added a channel yet" message that had nothing to do with the
button that was pressed.

Calling each handler function directly (as other tests in this suite do)
can't catch this class of bug — it bypasses the dispatcher's routing
entirely. This test instead builds the real Dispatcher and checks that
every `router` object defined anywhere under `dastyar/bot/handlers/` is
actually part of it, so a router silently left out of `bot/main.py` (this
one, or any future one) fails CI instead of shipping unreachable.
"""

import importlib
import pkgutil

import pytest
from aiogram import Router

import dastyar.bot.handlers as handlers_pkg


def _discover_handler_routers() -> dict[str, Router]:
    """Every `Router` instance named `router` at module level anywhere
    under `dastyar/bot/handlers/` (including subpackages like
    `platform_admin/` and `telegram_rubika/`)."""
    found: dict[str, Router] = {}
    for module_info in pkgutil.walk_packages(handlers_pkg.__path__, prefix=f"{handlers_pkg.__name__}."):
        module = importlib.import_module(module_info.name)
        router = getattr(module, "router", None)
        if isinstance(router, Router):
            found[module_info.name] = router
    return found


@pytest.mark.asyncio
async def test_every_handler_router_is_registered_on_the_real_dispatcher():
    from dastyar.bot.main import build_dispatcher

    dispatcher = await build_dispatcher()
    registered_names = {r.name for r in dispatcher.chain_tail}

    missing = [
        module_name for module_name, router in _discover_handler_routers().items()
        if router.name not in registered_names
    ]
    assert not missing, f"these handler modules define a router that build_dispatcher() never includes: {missing}"
