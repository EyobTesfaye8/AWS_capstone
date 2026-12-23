"""Health and readiness check endpoints."""

from fastapi import APIRouter, Depends
from app.api.dependencies import get_models
from app.models_loader.weights_loader import LoadedModels
from app.schemas.cv_response import HealthResponse

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
def health_check(models: LoadedModels = Depends(get_models)) -> HealthResponse:
    """Report service health, compute device, and active weights."""
    return HealthResponse(
        status="ok",
        device=models.device,
        yolo_loaded=models.yolo_model is not None,
        classifier_loaded=models.classifier_model is not None,
        yolo_weights=models.yolo_weights_label,
        classifier_weights=models.classifier_weights_label,
    )

