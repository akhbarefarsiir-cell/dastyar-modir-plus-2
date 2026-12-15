"""`TELEGRAM_PROXY_URL` used to crash the bot on startup with a raw
`python_socks` traceback when left as the .env.example's literal
`host:port` placeholder — this checks the friendly validation added in
`dastyar/bot/main.py` catches that (and other malformed values) with a
clear message instead.
"""

import pytest

from dastyar.bot.main import _validate_proxy_url


@pytest.mark.parametrize(
    "bad_url",
    [
        "http://user:pass@host:port",  # the .env.example placeholder, un-replaced
        "socks5://127.0.0.1:1080",  # unsupported scheme for this codepath
        "not-a-url-at-all",
        "http://",
    ],
)
def test_rejects_malformed_proxy_url(bad_url):
    with pytest.raises(RuntimeError, match="TELEGRAM_PROXY_URL"):
        _validate_proxy_url(bad_url)


@pytest.mark.parametrize(
    "good_url",
    [
        "http://1.2.3.4:8080",
        "http://user:pass@1.2.3.4:8080",
        "https://proxy.example.com:443",
    ],
)
def test_accepts_well_formed_proxy_url(good_url):
    _validate_proxy_url(good_url)  # must not raise
