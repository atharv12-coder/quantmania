"""Runtime health inspection service (real probes only, no simulated values)."""

from datetime import datetime, timezone
from importlib import metadata, util
import platform
import time

from app.core.config import Settings
from app.schemas.health import DependencyStatus, HealthResponse

_PROCESS_START = time.monotonic()


def _probe_python_package(package_name: str, display_name: str, future_note: str) -> DependencyStatus:
    """Check whether a Python package is actually installed in the active environment."""
    try:
        pkg_version = metadata.version(package_name)
        return DependencyStatus(
            name=display_name,
            available=True,
            version=pkg_version,
            status="ready",
            detail=f"{display_name} {pkg_version} installed and importable.",
        )
    except metadata.PackageNotFoundError:
        spec = util.find_spec(package_name.replace("-", "_"))
        if spec is not None:
            return DependencyStatus(
                name=display_name,
                available=True,
                version=None,
                status="ready",
                detail=f"{display_name} module present in runtime.",
            )
        return DependencyStatus(
            name=display_name,
            available=False,
            version=None,
            status="not_installed",
            detail=future_note,
        )


def build_health_report(settings: Settings) -> HealthResponse:
    """Assemble live runtime and integration readiness status."""
    dependencies = [
        _probe_python_package(
            "fastapi",
            "FastAPI",
            "Required for the API server.",
        ),
        _probe_python_package(
            "qiskit",
            "Qiskit",
            "Not installed in Phase 1 foundation; scheduled for quantum engine integration.",
        ),
        _probe_python_package(
            "qiskit-aer",
            "Qiskit Aer",
            "Not installed in Phase 1 foundation; scheduled for statevector/noise simulation.",
        ),
        DependencyStatus(
            name="PostgreSQL",
            available=settings.is_database_configured,
            version=None,
            status="ready" if settings.is_database_configured else "not_configured",
            detail=(
                "DATABASE_URL configured (connection pooling deferred to database phase)."
                if settings.is_database_configured
                else "DATABASE_URL not set; persistence scheduled for upcoming phase."
            ),
        ),
        DependencyStatus(
            name="LLM AI Engine",
            available=settings.is_ai_configured,
            version=None,
            status="ready" if settings.is_ai_configured else "not_configured",
            detail=(
                f"LLM provider ({settings.llm_provider or 'custom'}) key configured."
                if settings.is_ai_configured
                else "LLM_API_KEY not set; AI Quantum Tutor scheduled for future phase."
            ),
        ),
    ]

    fastapi_ready = any(dep.name == "FastAPI" and dep.available for dep in dependencies)
    return HealthResponse(
        status="healthy" if fastapi_ready else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        project_code=settings.project_code,
        phase=settings.current_phase,
        environment=settings.environment,
        python_version=platform.python_version(),
        timestamp_utc=datetime.now(timezone.utc).isoformat(),
        uptime_seconds=round(time.monotonic() - _PROCESS_START, 3),
        dependencies=dependencies,
    )
