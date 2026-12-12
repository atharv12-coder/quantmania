"""Health-check response schemas."""

from typing import Literal

from pydantic import BaseModel, Field


class DependencyStatus(BaseModel):
    """Real runtime inspection status for an expected platform dependency."""

    name: str
    available: bool
    version: str | None = None
    status: Literal["ready", "not_installed", "not_configured"]
    detail: str


class HealthResponse(BaseModel):
    """Structured health-check payload returned by /api/v1/health."""

    status: Literal["healthy", "degraded"]
    service: str
    version: str
    project_code: str
    phase: str
    environment: str
    python_version: str
    timestamp_utc: str
    uptime_seconds: float = Field(ge=0.0)
    dependencies: list[DependencyStatus]
