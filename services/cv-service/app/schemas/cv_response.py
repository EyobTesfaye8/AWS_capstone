"""Pydantic response schemas matching SRS Section 4.4 contracts."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

DiseaseCategory = Literal[
    "fungal",
    "bacterial",
    "viral",
    "pest",
    "nutrient_deficiency",
    "healthy",
    "unknown",
]


class QualityMetrics(BaseModel):
    """Diagnostic image quality measurements produced by OpenCV."""

    width: int = 0
    height: int = 0
    blur_laplacian: float = 0.0
    mean_brightness: float = 0.0
    file_size_bytes: int = 0


class QualityValidationResponse(BaseModel):
    """Response returned by /validate endpoint."""

    quality_passed: bool
    quality_issue: Optional[str] = None
    metrics: QualityMetrics


class PredictionItem(BaseModel):
    """Single localized crop disease/condition prediction."""

    label: str
    category: DiseaseCategory
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: List[int] = Field(
        min_length=4,
        max_length=4,
        description="Pixel coordinates [x_min, y_min, x_max, y_max].",
    )


class CVPredictResponse(BaseModel):
    """Full CV service contract (Member 1 -> Members 3, 4, 5)."""

    quality_passed: bool
    quality_issue: Optional[str] = None
    crop: Optional[str] = None
    severity_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    needs_expert_escalation: bool = False
    model_mode: str = "two_stage"
    metrics: Optional[QualityMetrics] = None
    predictions: List[PredictionItem] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Service readiness and loaded model status."""

    status: str
    device: str
    yolo_loaded: bool
    classifier_loaded: bool
    yolo_weights: str
    classifier_weights: str

