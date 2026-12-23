"""Pydantic request schemas for cv-service."""

from typing import Optional
from pydantic import BaseModel, Field


class PredictOptions(BaseModel):
    """Optional metadata sent alongside the uploaded crop image."""

    crop_hint: Optional[str] = Field(
        default=None,
        description="Optional crop hint from farm profile (e.g., 'tomato', 'maize').",
    )
    confidence_threshold: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Override default YOLO detection confidence threshold.",
    )

