"""Regression test for a real report: the AbanGateway connectivity test
showed "❌ اتصال به AbanGateway ناموفق بود: AbanGateway error 402 (None):
None" — completely uninformative, because `_request` discarded the raw
response body whenever it wasn't valid JSON (or didn't have the expected
`message`/`description` keys), leaving the admin with no way to tell what
actually went wrong on AbanGateway's side.
"""

import pytest

from dastyar.integrations import abangateway


class _FakeResponse:
    def __init__(self, status: int, *, json_body=None, text_body: str | None = None):
        self.status = status
        self._json_body = json_body
        self._text_body = text_body

    async def json(self):
        if self._json_body is None:
            raise ValueError("not JSON")
        return self._json_body

    async def text(self):
        return self._text_body or ""

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class _FakeSession:
    def __init__(self, response: _FakeResponse):
        self._response = response

    def request(self, method, url, **kwargs):
        return self._response


@pytest.mark.asyncio
async def test_a_non_json_error_body_is_surfaced_instead_of_discarded(monkeypatch):
    async def fake_get_session():
        return _FakeSession(_FakeResponse(402, text_body="Payment Required: account not verified"))

    monkeypatch.setattr(abangateway, "_get_session", fake_get_session)

    with pytest.raises(abangateway.AbanGatewayError) as exc_info:
        await abangateway._request("POST", "/api/v1/invoices", json_body={"amount_rial": 50000}, token="tok")

    assert exc_info.value.http_status == 402
    assert "account not verified" in str(exc_info.value)


@pytest.mark.asyncio
async def test_a_json_error_body_with_unexpected_keys_is_still_shown(monkeypatch):
    """AbanGateway might return valid JSON that just doesn't use the
    message/description keys _request normally looks for — showing the
    raw body beats "(None): None" here too."""
    async def fake_get_session():
        return _FakeSession(_FakeResponse(402, json_body={"error": "insufficient balance"}))

    monkeypatch.setattr(abangateway, "_get_session", fake_get_session)

    with pytest.raises(abangateway.AbanGatewayError) as exc_info:
        await abangateway._request("POST", "/api/v1/invoices", json_body={"amount_rial": 50000}, token="tok")

    assert "insufficient balance" in str(exc_info.value)


@pytest.mark.asyncio
async def test_402_with_code_not_yet_paid_still_raises_invoice_not_yet_paid(monkeypatch):
    """The one legitimate use of a 402 in this API (see abangateway.py's
    module docs) must still be distinguished from a genuine error."""
    async def fake_get_session():
        return _FakeSession(_FakeResponse(402, json_body={"code": "not_yet_paid"}))

    monkeypatch.setattr(abangateway, "_get_session", fake_get_session)

    with pytest.raises(abangateway.InvoiceNotYetPaid):
        await abangateway._request("POST", "/api/v1/invoices/inv_x/verify", token="tok")
