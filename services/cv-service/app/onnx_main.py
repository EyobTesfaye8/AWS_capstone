"""Standalone zero-PyTorch FastAPI entrypoint for Render Free Tier (512 MB RAM) using ONNX Runtime."""

from contextlib import asynccontextmanager
import os
from typing import Optional
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.logging import setup_logging
from app.schemas.cv_response import CVPredictResponse, HealthResponse, QualityValidationResponse
from app.services.image_validator import validate_image_bytes
from app.services.onnx_engine import DEFAULT_HF_BASE, OnnxTwoStageEngine

logger = setup_logging(os.getenv("LOG_LEVEL", "INFO"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    hf_base = os.getenv("ONNX_HF_BASE_URL", DEFAULT_HF_BASE)
    logger.info("Starting Agri-AI CV ONNX Service (source=%s)...", hf_base)
    app.state.engine = OnnxTwoStageEngine(hf_base_url=hf_base)
    yield
    logger.info("Shutting down Agri-AI CV ONNX Service")


def verify_api_key(x_api_key: Optional[str] = Header(default=None, alias="X-API-Key")) -> None:
    """Optional shared-secret auth for cross-account calls (active only when CV_API_KEY env var is set)."""
    expected = os.getenv("CV_API_KEY", settings.cv_api_key).strip()
    if expected and x_api_key != expected:
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key header.")


app = FastAPI(
    title="Agri-AI CV Service (ONNX Runtime)",
    version="4.0.0",
    description="OpenCV Quality Gate + Two-Stage YOLOv8 & ConvNeXt/EfficientNet FP32 ONNX Crop Disease API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["Health"])
def root(request: Request) -> dict:
    eng: OnnxTwoStageEngine = request.app.state.engine
    return {
        "service": "Agri-AI CV Service (ONNX Runtime)",
        "version": eng.model_version,
        "status": "ok",
        "crops": sorted({c.split("_", 1)[0].lower() for c in eng.clf_classes}),
        "num_classes": len(eng.clf_classes),
    }


@app.get("/health", response_model=HealthResponse, tags=["Health"])
def health(request: Request) -> HealthResponse:
    eng: OnnxTwoStageEngine = request.app.state.engine
    return HealthResponse(
        status="ok",
        device="cpu (onnxruntime)",
        yolo_loaded=True,
        classifier_loaded=True,
        yolo_weights=eng.yolo_weights_label,
        classifier_weights=eng.clf_weights_label,
    )


@app.post("/validate", response_model=QualityValidationResponse, tags=["Quality Gate"], dependencies=[Depends(verify_api_key)])
async def validate_crop_image(
    file: Optional[UploadFile] = File(default=None),
    image: Optional[UploadFile] = File(default=None),
) -> QualityValidationResponse:
    upload = file or image
    if upload is None:
        raise HTTPException(status_code=422, detail="Missing uploaded image ('file' or 'image' field required).")
    raw_bytes = await upload.read()
    res = validate_image_bytes(raw_bytes, content_type=upload.content_type)
    return QualityValidationResponse(quality_passed=res.passed, quality_issue=res.issue, metrics=res.metrics)


@app.post("/predict", response_model=CVPredictResponse, tags=["Prediction"], dependencies=[Depends(verify_api_key)])
@app.post("/validate-and-predict", response_model=CVPredictResponse, tags=["Prediction"], dependencies=[Depends(verify_api_key)])
async def predict_crop_disease(
    request: Request,
    file: Optional[UploadFile] = File(default=None),
    image: Optional[UploadFile] = File(default=None),
    crop_hint: Optional[str] = Form(default=None),
    confidence_threshold: Optional[float] = Form(default=None, ge=0.0, le=1.0),
) -> CVPredictResponse:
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

    eng: OnnxTwoStageEngine = request.app.state.engine
    return eng.predict(
        image_bgr=validation.image_bgr,
        metrics=validation.metrics,
        crop_hint=crop_hint,
        conf_threshold=confidence_threshold,
    )
