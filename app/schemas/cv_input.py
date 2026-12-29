
from typing import Optional

from pydantic import BaseModel, Field


class Prediction(BaseModel):
    label: str
    category: str
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: list[int]


class CVResult(BaseModel):
    quality_passed: bool
    quality_issue: Optional[str] = None
    crop: str
    predictions: list[Prediction]
