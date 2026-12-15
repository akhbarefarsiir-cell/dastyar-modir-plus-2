"""Thin, framework-independent client for AbanGateway's card-to-card
payment API (https://abangateway.ir/docs/api) — the user transfers a
unique, exact amount to a bank card and AbanGateway confirms the transfer
itself by matching the bank's own SMS notification, so no receipt upload
or manual admin review is needed.

One platform-wide account (`Settings.abangateway_api_token`), not
per-tenant, so this mirrors `telegram_api.py`'s plain module-level client
rather than a per-instance class like `rubika_client.py` (which needs a
distinct token per `RubikaDestination`).
"""

import logging

import aiohttp
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from dastyar.config import get_settings

logger = logging.getLogger(__name__)


class AbanGatewayError(Exception):
    """A real API error (bad amount, expired/missing invoice, wrong or
    missing token, network failure, ...) — never a "not paid yet" signal,
    see `InvoiceNotYetPaid` for that.
    """

    def __init__(self, http_status: int, code: str | None, message: str | None = None):
        self.http_status = http_status
        self.code = code
        super().__init__(f"AbanGateway error {http_status} ({code}): {message}")


class InvoiceNotYetPaid(Exception):
    """`verify_invoice` was called before AbanGateway detected any transfer
    (HTTP 402, `not_yet_paid`) — an expected, routine outcome while the
    user hasn't paid (or the SMS match hasn't landed yet), never treated as
    a failure.
    """


def _base_url() -> str:
    return get_settings().abangateway_base_url.rstrip("/")


def _headers(token: str | None = None) -> dict:
    return {"Authorization": f"Bearer {token or get_settings().abangateway_api_token}"}


_session: aiohttp.ClientSession | None = None


async def _get_session() -> aiohttp.ClientSession:
    global _session
    if _session is None or _session.closed:
        _session = aiohttp.ClientSession()
    return _session


@retry(
    reraise=True,
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=1, max=10),
    retry=retry_if_exception_type((aiohttp.ClientError,)),
)
async def _request(method: str, path: str, *, json_body: dict | None = None, token: str | None = None) -> dict:
    effective_token = token or get_settings().abangateway_api_token
    if not effective_token:
        raise AbanGatewayError(0, "not_configured", "ABANGATEWAY_API_TOKEN is not set")

    url = f"{_base_url()}{path}"
    session = await _get_session()
    async with session.request(
        method, url, json=json_body, headers=_headers(effective_token), timeout=aiohttp.ClientTimeout(total=15),
    ) as resp:
        try:
            data = await resp.json()
        except (aiohttp.ContentTypeError, ValueError):
            # Not a JSON body (an HTML error page, a plain-text message, an
            # empty body, ...) — fall back to the raw response text instead
            # of silently discarding it, so a caller ever sees *why* a
            # request failed instead of an opaque "(None): None".
            data = {}
            raw_text = (await resp.text())[:500]
        else:
            raw_text = None

        if resp.status == 402 and data.get("code") == "not_yet_paid":
            raise InvoiceNotYetPaid()
        if resp.status >= 400:
            # A JSON body under keys other than message/description is
            # still more useful than nothing — show the raw dict rather
            # than silently reporting "(None): None".
            message = data.get("message") or data.get("description") or raw_text or (str(data) if data else None)
            raise AbanGatewayError(resp.status, data.get("code"), message)
        return data


async def create_invoice(
    amount_rial: int, *, order_id: str | None = None, callback_url: str | None = None, description: str | None = None,
    token: str | None = None,
) -> dict:
    """Amount must already be in Rial (AbanGateway's own unit) — callers
    working in Toman (this project's `Plan.currency`) must multiply by 10
    first; see `payment_gateway.AbanGatewayAdapter.create_payment_request`.

    `token`, when given, overrides `.env`'s `ABANGATEWAY_API_TOKEN` — used
    by callers that first resolve a Platform-Admin-set token via
    `payment_gateway.get_effective_abangateway_token`.
    """
    body: dict = {"amount_rial": amount_rial}
    if order_id:
        body["order_id"] = order_id[:128]
    if callback_url:
        body["callback_url"] = callback_url
    if description:
        body["description"] = description[:1000]
    return await _request("POST", "/api/v1/invoices", json_body=body, token=token)


async def get_invoice(invoice_id: str, *, token: str | None = None) -> dict:
    return await _request("GET", f"/api/v1/invoices/{invoice_id}", token=token)


async def verify_invoice(invoice_id: str, *, token: str | None = None) -> dict:
    """AbanGateway's own idempotency rule ("only the first successful call
    verifies, every later one returns 409 `already_verified`") means a
    redelivered webhook or an overlapping poll tick safely no-ops here
    instead of double-crediting — treated the same as a fresh success.
    """
    try:
        return await _request("POST", f"/api/v1/invoices/{invoice_id}/verify", token=token)
    except AbanGatewayError as exc:
        if exc.http_status == 409 and exc.code == "already_verified":
            return {"verified": True, "invoice_id": invoice_id}
        raise


async def cancel_invoice(invoice_id: str, *, token: str | None = None) -> dict:
    return await _request("POST", f"/api/v1/invoices/{invoice_id}/cancel", token=token)


def invoice_id_from_payment_url(payment_url: str) -> str:
    """`payment_url` looks like https://abangateway.ir/pay/inv_xxxx — the
    trailing path segment is the invoice id AbanGateway's own endpoints
    take. This is the only place that id is durably stored (`Payment.
    gateway_reference`), so every other caller (the poll cron, the
    webhook) recovers it this way instead of a second stored column.
    """
    return payment_url.rstrip("/").rsplit("/", 1)[-1]
