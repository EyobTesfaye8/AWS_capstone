"""FastAPI dependency providers for shared loaded CV models."""

from fastapi import Request
from app.models_loader.weights_loader import LoadedModels
from app.services.detector import CropDiseaseDetector


def get_models(request: Request) -> LoadedModels:
    """Retrieve preloaded models from FastAPI app state."""
    return request.app.state.models


def get_detector(request: Request) -> CropDiseaseDetector:
    """Construct detector bound to shared preloaded models."""
    return CropDiseaseDetector(request.app.state.models)

