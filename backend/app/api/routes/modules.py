"""Endpoints exposing the SIH26140 learning-module catalog."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status

from app.core.config import Settings, get_settings
from app.schemas.module import LearningModule, ModulesCatalogResponse
from app.services.module_catalog import get_module_by_id, list_modules

router = APIRouter(prefix="/modules", tags=["Modules"])

ModuleSlugParam = Annotated[
    str,
    Path(
        min_length=2,
        max_length=64,
        pattern=r"^[a-z0-9-]+$",
        description="URL-safe module slug identifier (lowercase alphanumeric and hyphens).",
    ),
]


@router.get(
    "",
    response_model=ModulesCatalogResponse,
    summary="List registered SIH26140 learning modules",
)
def get_modules(settings: Settings = Depends(get_settings)) -> ModulesCatalogResponse:
    """Return the structured roadmap for all nine proposed learning modules."""
    modules = list_modules()
    return ModulesCatalogResponse(
        project_code=settings.project_code,
        total_modules=len(modules),
        modules=modules,
    )


@router.get(
    "/{module_id}",
    response_model=LearningModule,
    summary="Get metadata for a specific proposed learning module",
)
def get_module(module_id: ModuleSlugParam) -> LearningModule:
    """Return metadata for a single proposed module or raise 404 if unknown."""
    module = get_module_by_id(module_id)
    if module is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Module '{module_id}' was not found in the SIH26140 catalog.",
        )
    return module
