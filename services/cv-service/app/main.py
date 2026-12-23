"""FastAPI entrypoint for Member 1 Computer Vision & Quality Gate microservice."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import api_router
from app.core.config import settings
from app.core.logging import setup_logging
from app.models_loader.weights_loader import load_models

logger = setup_logging(settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load Stage-1 YOLOv8 and Stage-2 EfficientNet weights once at startup."""
    logger.info("Starting %s in %s mode...", settings.app_name, settings.app_env)
    app.state.models = load_models()
    yield
    logger.info("Shutting down %s", settings.app_name)


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="OpenCV Image Quality Gate + Two-Stage YOLOv8 & EfficientNet Crop Disease Detection",
    lifespan=lifespan,
)

# Allow Vercel frontend, Hugging Face Spaces, and local dev trials to call /predict directly
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)

