"""Top-level API v1 router registration."""

from fastapi import APIRouter

from app.api.routes.health import router as health_router
from app.api.routes.modules import router as modules_router
from app.api.routes.tutor import router as tutor_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(modules_router)
api_router.include_router(tutor_router)
