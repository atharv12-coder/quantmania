"""Gemini API client for educational tutor responses."""

from typing import Any

import httpx

from app.core.config import Settings

GEMINI_GENERATE_CONTENT_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "{model}:generateContent"
)


class GeminiRequestError(Exception):
    """A safe, user-facing Gemini request failure."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


async def generate_gemini_answer(question: str, settings: Settings) -> str:
    """Request a text answer from Gemini without exposing credentials."""
    provider = settings.llm_provider.strip().lower()
    if provider not in {"google_gemini", "gemini"}:
        raise GeminiRequestError(
            503,
            "The AI tutor is not configured for Google Gemini.",
        )
    if not settings.llm_api_key.strip():
        raise GeminiRequestError(
            503,
            "The AI tutor API key is not configured on the backend.",
        )

    url = GEMINI_GENERATE_CONTENT_URL.format(model=settings.llm_model)
    request_body = {
        "systemInstruction": {
            "parts": [
                {
                    "text": (
                        "You are QuantumLearn AI, a helpful tutor for quantum "
                        "science. Explain concepts clearly, distinguish "
                        "established facts from simplified visualizations, "
                        "and keep answers focused."
                    )
                }
            ]
        },
        "contents": [{"role": "user", "parts": [{"text": question}]}],
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                url,
                headers={"x-goog-api-key": settings.llm_api_key},
                json=request_body,
            )
    except httpx.TimeoutException as error:
        raise GeminiRequestError(
            504,
            "Gemini did not respond before the request timed out.",
        ) from error
    except httpx.RequestError as error:
        raise GeminiRequestError(
            502,
            "Unable to connect to the Gemini API.",
        ) from error

    if response.is_error:
        raise GeminiRequestError(
            502,
            f"Gemini rejected the request (HTTP {response.status_code}); "
            "check the API key and model configuration.",
        )

    try:
        payload: Any = response.json()
    except ValueError as error:
        raise GeminiRequestError(
            502,
            "Gemini returned an invalid response.",
        ) from error

    candidates = payload.get("candidates") if isinstance(payload, dict) else None
    candidate = candidates[0] if isinstance(candidates, list) and candidates else None
    content = candidate.get("content") if isinstance(candidate, dict) else None
    parts = content.get("parts") if isinstance(content, dict) else None
    answer = (
        "".join(
            part["text"]
            for part in parts
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        ).strip()
        if isinstance(parts, list)
        else ""
    )
    if not answer:
        raise GeminiRequestError(
            502,
            "Gemini returned no text for this question.",
        )
    return answer
