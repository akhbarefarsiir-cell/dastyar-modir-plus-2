"""`telegram_api` used to open a brand new `aiohttp.ClientSession` (a fresh
TCP+TLS handshake) for every single call to api.telegram.org. On a network
where Telegram is reached through a VPN/proxy, that per-call setup cost is
real added latency on top of raw transfer bandwidth — this checks the
shared, reused session actually gets reused instead of silently going back
to a fresh one per call.
"""

import dastyar.integrations.telegram_api as telegram_api


async def test_get_session_returns_the_same_session_across_calls(monkeypatch):
    monkeypatch.setattr(telegram_api, "_session", None)

    first = await telegram_api._get_session()
    second = await telegram_api._get_session()

    assert first is second
    await first.close()


async def test_get_session_opens_a_fresh_one_if_the_cached_session_is_closed(monkeypatch):
    monkeypatch.setattr(telegram_api, "_session", None)

    first = await telegram_api._get_session()
    await first.close()

    second = await telegram_api._get_session()

    assert second is not first
    assert not second.closed
    await second.close()
