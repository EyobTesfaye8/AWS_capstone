"""Two-stage crop disease detection and classification endpoints."""

from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.api.dependencies import get_detector
from app.schemas.cv_response import CVPredictResponse
from app.services.detector import CropDiseaseDetector
from app.services.image_validator import validate_image_bytes

router = APIRouter(tags=["Prediction"])


@router.post("/predict", response_model=CVPredictResponse)
@router.post("/validate-and-predict", response_model=CVPredictResponse)
async def predict_crop_disease(
    file: Optional[UploadFile] = File(default=None, description="Crop leaf photo (JPEG or PNG, max 10 MB)."),
    image: Optional[UploadFile] = File(default=None, description="Alias form field used by core backend."),
    crop_hint: Optional[str] = Form(default=None, description="Optional crop hint (e.g., tomato, maize)."),
    confidence_threshold: Optional[float] = Form(default=None, ge=0.0, le=1.0),
    detector: CropDiseaseDetector = Depends(get_detector),
) -> CVPredictResponse:
    """Validate image quality with OpenCV, then run Two-Stage YOLOv8 + EfficientNet inference."""
    upload = file or image
    if upload is None:
        raise HTTPException(status_code=422, detail="Missing uploaded image ('file' or 'image' field required).")

    raw_bytes = await upload.read()
    validation = validate_image_bytes(raw_bytes, content_type=upload.content_type)

    if not validation.passed or validation.image_bgr is None:
        return CVPredictResponse(
            quality_passed=False,
            quality_issue=validation.issue,
            crop=crop_hint.lower() if crop_hint else None,
            severity_pct=0.0,
            needs_expert_escalation=False,
            model_mode="quality_gate_rejected",
            metrics=validation.metrics,
            predictions=[],
        )

    return detector.predict(
        image_bgr=validation.image_bgr,
        metrics=validation.metrics,
        crop_hint=crop_hint,
        conf_threshold=confidence_threshold,
    )

