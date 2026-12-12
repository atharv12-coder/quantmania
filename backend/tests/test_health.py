"""Pytest suite for Phase 1 foundation endpoints and validation."""

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def _build_test_client() -> TestClient:
    settings = Settings(
        environment="development",
        cors_origins=["http://localhost:5173"],
        database_url="",
        llm_api_key="",
    )
    return TestClient(create_app(settings_override=settings))


def test_root_discovery_endpoint() -> None:
    client = _build_test_client()
    response = client.get("/")
    assert response.status_code == 200
    payload = response.json()
    assert payload["project_code"] == "SIH26140"
    assert payload["health_endpoint"] == "/api/v1/health"


def test_health_endpoint_reports_real_runtime_status() -> None:
    client = _build_test_client()
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    payload = response.json()

    assert payload["status"] == "healthy"
    assert payload["project_code"] == "SIH26140"
    assert payload["environment"] == "development"
    assert isinstance(payload["uptime_seconds"], float)
    assert payload["uptime_seconds"] >= 0

    dep_map = {dep["name"]: dep for dep in payload["dependencies"]}
    assert dep_map["FastAPI"]["available"] is True
    assert dep_map["FastAPI"]["status"] == "ready"
    assert dep_map["PostgreSQL"]["status"] == "not_configured"
    assert dep_map["LLM AI Engine"]["status"] == "not_configured"


def test_modules_catalog_returns_registered_modules() -> None:
    client = _build_test_client()
    response = client.get("/api/v1/modules")
    assert response.status_code == 200
    payload = response.json()

    assert payload["total_modules"] == 10
    assert len(payload["modules"]) == 10
    assert [m["order"] for m in payload["modules"]] == list(range(1, 11))
    assert payload["modules"][-1]["id"] == "molecular-lab"


def test_single_module_lookup_and_validation() -> None:
    client = _build_test_client()

    valid_response = client.get("/api/v1/modules/quantum-foundations")
    assert valid_response.status_code == 200
    assert valid_response.json()["order"] == 1

    missing_response = client.get("/api/v1/modules/unknown-module")
    assert missing_response.status_code == 404

    invalid_format_response = client.get("/api/v1/modules/Bad_Slug!")
    assert invalid_format_response.status_code == 422
    assert invalid_format_response.json()["error"] == "validation_error"


def test_cors_allows_configured_frontend_origin() -> None:
    client = _build_test_client()
    response = client.options(
        "/api/v1/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"
