"""Payment Gateway port (section 21, "درگاه پرداخت"). Real Iranian gateway
integrations plug in here as a new Adapter class — `subscription_service`
only ever talks to `PaymentGatewayPort`, so adding a gateway never touches
Core. `AbanGatewayAdapter` (below) is the first real one: automatic
card-to-card via https://abangateway.ir/docs/api.
"""

import uuid
from abc import ABC, abstractmethod

from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.config import get_settings


async def get_effective_abangateway_token(session: AsyncSession) -> str:
    """A Platform Admin can set/rotate the live AbanGateway token from
    inside the bot itself (`padmin:abantoken`, stored as a GlobalSetting) —
    that value always wins when present, so a token change or rotation
    never needs a server login or a redeploy. `.env`'s
    `ABANGATEWAY_API_TOKEN` stays as the bootstrap/fallback value for a
    fresh deployment that hasn't set one via the bot yet.
    """
    from dastyar.services import global_settings_service

    db_token = await global_settings_service.get_setting(session, "abangateway_api_token")
    if isinstance(db_token, str) and db_token:
        return db_token
    return get_settings().abangateway_api_token


async def is_gateway_configured(session: AsyncSession) -> bool:
    return bool(await get_effective_abangateway_token(session))


class PaymentGatewayPort(ABC):
    @abstractmethod
    async def create_payment_request(self, session: AsyncSession, amount: float, description: str) -> str:
        """Returns a redirect URL (or reference) the user completes payment at."""

    @abstractmethod
    async def verify_payment(self, session: AsyncSession, reference: str) -> bool:
        """Returns True if the transaction is confirmed paid."""


class MockGatewayAdapter(PaymentGatewayPort):
    """Development/testing stand-in — no real gateway credentials exist yet.
    `get_gateway()` only ever returns this when no AbanGateway token is
    configured anywhere (Platform-Admin-set or `.env`); as soon as one
    exists, `AbanGatewayAdapter` takes over automatically.
    """

    async def create_payment_request(self, session: AsyncSession, amount: float, description: str) -> str:
        return f"mock://pay/{uuid.uuid4()}"

    async def verify_payment(self, session: AsyncSession, reference: str) -> bool:
        return reference.startswith("mock://")


class PaymentNotYetConfirmed(Exception):
    """Signals "not confirmed yet, safe to check again later" — distinct
    from an outright rejection so a caller (`subscription_service.
    confirm_gateway_payment`) never marks a still-pending payment REJECTED
    just because the gateway hasn't seen the transfer land yet.
    """


class GatewayUnavailableError(Exception):
    """The gateway couldn't be reached, isn't configured, or rejected the
    request outright (bad amount, expired invoice, ...) — shown to the
    user as "try again later", never silently swallowed.
    """


class AbanGatewayAdapter(PaymentGatewayPort):
    """Card-to-card via AbanGateway (https://abangateway.ir/docs/api) — the
    user transfers a unique exact amount to a bank card, and AbanGateway
    confirms the transfer itself by matching the bank's own SMS
    notification; no receipt upload or manual admin review needed.
    """

    async def create_payment_request(self, session: AsyncSession, amount: float, description: str) -> str:
        from dastyar.integrations import abangateway

        # `amount` (a Plan's price) is stored in Toman (`Plan.currency ==
        # "IRT"`); AbanGateway's API is denominated in Rial (1 Toman = 10
        # Rial) — getting this conversion wrong would under/overcharge by
        # exactly 10x, so it's kept explicit and commented rather than
        # buried in a bare `* 10`.
        amount_rial = int(round(amount)) * 10
        settings = get_settings()
        token = await get_effective_abangateway_token(session)
        try:
            invoice = await abangateway.create_invoice(
                amount_rial,
                order_id=description[:128],
                description=description,
                callback_url=settings.abangateway_public_callback_url or None,
                token=token,
            )
        except abangateway.AbanGatewayError as exc:
            raise GatewayUnavailableError(str(exc)) from exc
        return invoice["payment_url"]

    async def verify_payment(self, session: AsyncSession, reference: str) -> bool:
        from dastyar.integrations import abangateway

        invoice_id = abangateway.invoice_id_from_payment_url(reference)
        token = await get_effective_abangateway_token(session)
        try:
            result = await abangateway.verify_invoice(invoice_id, token=token)
        except abangateway.InvoiceNotYetPaid:
            raise PaymentNotYetConfirmed() from None
        except abangateway.AbanGatewayError:
            return False
        return bool(result.get("verified"))


async def get_gateway(session: AsyncSession) -> PaymentGatewayPort:
    """Which adapter backs a payment is decided purely by whether a usable
    AbanGateway token exists (`get_effective_abangateway_token`) — never a
    separate on/off setting that could drift out of sync with it. Setting
    a token from `padmin:abantoken` therefore activates real payments
    immediately; there is nothing else to configure.
    """
    if await get_effective_abangateway_token(session):
        return AbanGatewayAdapter()
    return MockGatewayAdapter()
