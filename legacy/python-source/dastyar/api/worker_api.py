"""Internal health/metrics for Workers (section 51) — not meant for public
exposure; put behind an internal network/ingress rule in deployment.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.api.deps import get_db
from dastyar.services import monitoring_service

router = APIRouter(prefix="/worker", tags=["worker"])


@router.get("/health")
async def health(session: AsyncSession = Depends(get_db)):
    return await monitoring_service.get_monitoring_snapshot(session)
