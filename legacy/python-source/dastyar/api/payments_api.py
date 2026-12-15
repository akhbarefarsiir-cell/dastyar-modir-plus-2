"""AbanGateway card-to-card webhook receiver — an optional speed-up over
`workers/tasks.py::check_pending_gateway_payments`'s polling fallback,
which is what actually guarantees delivery in the default deployment (no
public domain/SSL exposed for `dastyar-api`, see docs/DEPLOYMENT.md
section 7). Safe to leave `ABANGATEWAY_PUBLIC_CALLBACK_URL` unset — the
poll cron picks up the same confirmation within about a minute either way.
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.api.deps import get_db
from dastyar.integrations import abangateway
from dastyar.models.enums import PaymentMethod, PaymentStatus
from dastyar.models.subscription import Payment
from dastyar.services import subscription_service

router = APIRouter(prefix="/payments", tags=["payments"])


@router.post("/abangateway/callback")
async def abangateway_callback(request: Request, session: AsyncSession = Depends(get_db)) -> dict:
    """Never trusts the webhook body's own claimed status — always
    re-verifies directly with AbanGateway (`confirm_gateway_payment`)
    before activating anything. Always returns 200 so AbanGateway doesn't
    retry-storm us over an invoice we simply don't recognize (already
    processed, or from a different environment/token).
    """
    try:
        body = await request.json()
    except ValueError:
        return {"ok": False}

    invoice_id = body.get("invoice_id")
    if not invoice_id:
        return {"ok": False}

    candidates = (await session.execute(
        select(Payment).where(Payment.method == PaymentMethod.GATEWAY, Payment.status == PaymentStatus.PENDING_REVIEW)
    )).scalars().all()
    match = next((p for p in candidates if abangateway.invoice_id_from_payment_url(p.gateway_reference or "") == invoice_id), None)
    if match is None:
        return {"ok": False}

    await subscription_service.confirm_gateway_payment(session, match)
    await session.commit()
    return {"ok": True}
