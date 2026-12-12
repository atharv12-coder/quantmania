"""AI tutor endpoint backed by Google Gemini."""

from fastapi import APIRouter, Depends, HTTPException

from app.core.config import Settings, get_settings
from app.schemas.tutor import TutorAnswer, TutorQuestion
from app.services.gemini_service import GeminiRequestError, generate_gemini_answer

router = APIRouter(prefix="/tutor", tags=["AI Tutor"])


@router.post(
    "/ask",
    response_model=TutorAnswer,
    summary="Ask the QuantumLearn AI tutor a question",
)
async def ask_tutor(
    question: TutorQuestion,
    settings: Settings = Depends(get_settings),
) -> TutorAnswer:
    """Return a tutor answer using the backend-configured Gemini API key."""
    try:
        answer = await generate_gemini_answer(question.question, settings)
    except GeminiRequestError as error:
        raise HTTPException(
            status_code=error.status_code,
            detail=error.detail,
        ) from error

    return TutorAnswer(
        answer=answer,
        provider="google_gemini",
        model=settings.llm_model,
    )
