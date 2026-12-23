"""Standalone OpenCV image quality validation endpoint."""

from fastapi import APIRouter, File, UploadFile
from app.schemas.cv_response import QualityValidationResponse
from app.services.image_validator import validate_image_bytes

router = APIRouter(tags=["Quality Gate"])


@router.post("/validate", response_model=QualityValidationResponse)
async def validate_crop_image(
    file: UploadFile = File(..., description="Crop leaf image (JPEG or PNG, max 10 MB)."),
) -> QualityValidationResponse:
    """Validate crop image blur, brightness, resolution, and file format."""
    raw_bytes = await file.read()
    result = validate_image_bytes(raw_bytes, content_type=file.content_type)
    return QualityValidationResponse(
        quality_passed=result.passed,
        quality_issue=result.issue,
        metrics=result.metrics,
    )

