"""Tests for the Gemini-backed AI tutor endpoint and service."""

import asyncio

import httpx
from fastapi.testclient import TestClient

from app.api.routes import tutor
from app.core.config import Settings
from app.main import create_app
from app.services import gemini_service


def test_tutor_reports_missing_backend_key() -> None:
    settings = Settings(
        llm_provider="google_gemini",
        llm_api_key="",
    )
    client = TestClient(create_app(settings_override=settings))

    response = client.post(
        "/api/v1/tutor/ask",
        json={"question": "What is nuclear fission?"},
    )

    assert response.status_code == 503
    assert "API key is not configured" in response.json()["detail"]


def test_tutor_endpoint_returns_gemini_answer(monkeypatch) -> None:
    settings = Settings(
        llm_provider="google_gemini",
        llm_api_key="test-only-key",
    )
    client = TestClient(create_app(settings_override=settings))

    async def fake_answer(question: str, _: Settings) -> str:
        assert question == "What is nuclear fission?"
        return "A heavy nucleus splits into lighter nuclei."

    monkeypatch.setattr(tutor, "generate_gemini_answer", fake_answer)
    response = client.post(
        "/api/v1/tutor/ask",
        json={"question": "What is nuclear fission?"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "answer": "A heavy nucleus splits into lighter nuclei.",
        "provider": "google_gemini",
        "model": "gemini-3.5-flash",
    }


def test_gemini_service_sends_key_in_header_and_extracts_text(monkeypatch) -> None:
    captured_request: dict[str, object] = {}

    class MockAsyncClient:
        def __init__(self, timeout: float) -> None:
            assert timeout == 60.0

        async def __aenter__(self) -> "MockAsyncClient":
            return self

        async def __aexit__(self, *_: object) -> None:
            return None

        async def post(self, url: str, *, headers: dict[str, str], json: dict) -> httpx.Response:
            captured_request["url"] = url
            captured_request["headers"] = headers
            captured_request["json"] = json
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [{"text": "A fission reaction splits a nucleus."}]
                            }
                        }
                    ]
                },
            )

    monkeypatch.setattr(gemini_service.httpx, "AsyncClient", MockAsyncClient)
    settings = Settings(
        llm_provider="google_gemini",
        llm_api_key="test-only-key",
        llm_model="gemini-3.8-flash",
    )

    answer = asyncio.run(
        gemini_service.generate_gemini_answer(
            "Explain fission.",
            settings,
        )
    )

    assert answer == "A fission reaction splits a nucleus."
    assert captured_request["url"] == (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        "gemini-3.8-flash:generateContent"
    )
    assert captured_request["headers"] == {"x-goog-api-key": "test-only-key"}
    assert "test-only-key" not in str(captured_request["url"])
