"""Application configuration loaded from environment variables."""

from functools import lru_cache
import json
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings validated from environment variables."""

    app_name: str = Field(default="QuantumLearn AI API", min_length=1, max_length=120)
    app_version: str = Field(default="0.1.0", min_length=1, max_length=32)
    project_code: str = Field(default="SIH26140", min_length=1, max_length=32)
    current_phase: str = Field(default="Phase 1 - Foundation", min_length=1, max_length=80)
    environment: Literal["development", "staging", "production"] = "development"
    debug: bool = True

    host: str = Field(default="127.0.0.1", min_length=1)
    port: int = Field(default=8000, ge=1, le=65535)
    api_v1_prefix: str = Field(default="/api/v1", pattern=r"^/[a-zA-Z0-9/_-]*$")
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # Provider credentials are read from the backend environment and never returned.
    database_url: str = ""
    llm_provider: str = ""
    llm_api_key: str = ""
    llm_model: str = Field(
        default="gemini-3.5-flash",
        pattern=r"^[a-zA-Z0-9._-]+$",
        min_length=1,
        max_length=80,
    )

    model_config = SettingsConfigDict(
        env_prefix="QUANTUMLEARN_",
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> list[str]:
        """Accept either a JSON array or a comma-separated list of origins."""
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                if not isinstance(parsed, list):
                    raise ValueError("CORS_ORIGINS JSON value must be a list of strings")
                return [str(item).strip() for item in parsed if str(item).strip()]
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        raise ValueError("CORS_ORIGINS must be a list or comma-separated string")

    @property
    def is_database_configured(self) -> bool:
        """Return whether a database connection string has been provided."""
        return bool(self.database_url.strip())

    @property
    def is_ai_configured(self) -> bool:
        """Return whether an LLM provider key has been provided."""
        return bool(self.llm_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
