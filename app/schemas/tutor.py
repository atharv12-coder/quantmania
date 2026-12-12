"""Request and response schemas for the AI tutor."""

from pydantic import BaseModel, Field, field_validator


class TutorQuestion(BaseModel):
    """A learner question sent to the AI tutor."""

    question: str = Field(min_length=1, max_length=4000)

    @field_validator("question")
    @classmethod
    def question_must_not_be_blank(cls, value: str) -> str:
        question = value.strip()
        if not question:
            raise ValueError("Question must not be blank.")
        return question


class TutorAnswer(BaseModel):
    """Text answer returned by the configured AI tutor."""

    answer: str
    provider: str
    model: str
