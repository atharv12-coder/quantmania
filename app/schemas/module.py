"""Module catalog schemas for the 9 proposed SIH26140 modules."""

from typing import Literal

from pydantic import BaseModel, Field


class LearningModule(BaseModel):
    """Metadata describing a registered SIH26140 learning module."""

    id: str = Field(pattern=r"^[a-z0-9-]+$")
    order: int = Field(ge=1, le=10)
    title: str
    short_title: str
    category: Literal["Core Theory", "Simulation", "AI & Assessment", "Analytics"]
    status: Literal["planned", "in_progress", "active"]
    target_phase: str
    summary: str
    planned_capabilities: list[str]


class ModulesCatalogResponse(BaseModel):
    """Collection response for all registered platform modules."""

    project_code: str
    total_modules: int
    modules: list[LearningModule]
