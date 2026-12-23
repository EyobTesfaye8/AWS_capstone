"""Standalone OpenCV image quality validation endpoint."""

from typing import Optional
from fastapi import APIRouter, File, HTTPException, UploadFile
from app.schemas.cv_response import QualityValidationResponse
from app.services.image_validator import validate_image_bytes

router = APIRouter(tags=["Quality Gate"])


@router.post("/validate", response_model=QualityValidationResponse)
async def validate_crop_image(
    file: Optional[UploadFile] = File(default=None, description="Crop leaf image (JPEG or PNG, max 10 MB)."),
    image: Optional[UploadFile] = File(default=None, description="Alias form field used by core backend."),
) -> QualityValidationResponse:
    """Validate crop image blur, brightness, resolution, and file format."""
    upload = file or image
    if upload is None:
        raise HTTPException(status_code=422, detail="Missing uploaded image ('file' or 'image' field required).")

    raw_bytes = await upload.read()
    result = validate_image_bytes(raw_bytes, content_type=upload.content_type)
    return QualityValidationResponse(
        quality_passed=result.passed,
        quality_issue=result.issue,
        metrics=result.metrics,
    )

