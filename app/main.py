"""FastAPI application entry point and factory for QuantumLearn AI."""

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.logging_config import configure_logging

logger = logging.getLogger(__name__)


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Create and configure a modular FastAPI application instance."""
    settings = settings_override or get_settings()
    configure_logging(settings.log_level)

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Backend API foundation for QuantumLearn AI — "
            "AI-Based Interactive Quantum Algorithm Learning Platform (SIH26140)."
        ),
        debug=settings.debug,
    )
    application.dependency_overrides[get_settings] = lambda: settings

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        logger.warning("Validation error on %s: %s", request.url.path, exc.errors())
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "error": "validation_error",
                "message": "Request validation failed.",
                "details": exc.errors(),
            },
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error on %s", request.url.path, exc_info=exc)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": "internal_server_error",
                "message": "An unexpected internal server error occurred.",
            },
        )

    application.include_router(api_router, prefix=settings.api_v1_prefix)

    @application.get("/", tags=["Meta"])
    def read_root() -> dict[str, str]:
        """Return basic service discovery metadata."""
        return {
            "service": settings.app_name,
            "project_code": settings.project_code,
            "phase": settings.current_phase,
            "health_endpoint": f"{settings.api_v1_prefix}/health",
            "docs_url": "/docs",
        }

    return application


app = create_app()
