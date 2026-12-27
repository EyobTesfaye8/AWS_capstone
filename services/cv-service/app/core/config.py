"""Configuration settings for the Computer Vision microservice."""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Environment-backed runtime settings for cv-service."""

    app_name: str = "Agri-AI CV Service"
    app_env: str = "development"
    port: int = 8001
    log_level: str = "INFO"

    # Two-stage model weights (relative to services/cv-service/ unless absolute)
    yolo_weights_path: str = "weights/yolov8n_plantdoc_best.pt"
    fallback_yolo_weights: str = "weights/yolov8n.pt"
    classifier_weights_path: str = "weights/efficientnet_b0_crop_best.pt"
    classifier_backbone: str = "efficientnet_b0"
    roi_context_pad: float = 0.12
    min_roi_size_px: int = 24
    device: str = "auto"

    # Inference & safety thresholds
    confidence_threshold: float = 0.25
    iou_threshold: float = 0.45
    escalation_threshold: float = 0.70
    yolo_disease_weight: float = 0.10  # 10% Stage-1 disease deduction + 90% Stage-2 classifier

    # OpenCV image quality gate thresholds
    min_blur_laplacian: float = 75.0
    min_brightness: float = 40.0
    max_brightness: float = 235.0
    min_image_width: int = 224
    min_image_height: int = 224
    max_file_size_mb: int = 10

    # Optional AWS S3 weights sync (for App Runner / EC2 / SageMaker deployments)
    aws_region: str = "us-east-1"
    s3_weights_bucket: str = ""
    s3_weights_prefix: str = "v4_onnx"

    # Optional shared API key for cross-account calls (leave empty to allow open access)
    cv_api_key: str = ""

    model_config = SettingsConfigDict(
        env_file=str(SERVICE_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def resolve_path(self, raw_path: str) -> Path:
        """Resolve a configured path relative to the cv-service root."""
        p = Path(raw_path)
        return p if p.is_absolute() else SERVICE_ROOT / p


settings = Settings()

