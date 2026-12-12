"""Health-check endpoint for verifying backend readiness and dependencies."""

from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.health import HealthResponse
from app.services.health_service import build_health_report

router = APIRouter(tags=["Health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check API health and runtime dependency status",
)
def get_health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Return live backend health, uptime, and real dependency availability."""
    return build_health_report(settings)
