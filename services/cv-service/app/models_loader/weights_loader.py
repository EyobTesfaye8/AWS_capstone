"""Load Stage-1 YOLOv8 detector and Stage-2 EfficientNet classifier weights."""

from dataclasses import dataclass
import logging
from pathlib import Path
from typing import Dict, Optional
import torch
import timm
from ultralytics import YOLO

from app.core.config import settings

logger = logging.getLogger("cv-service.weights")


@dataclass
class LoadedModels:
    """Container holding active Stage-1 and Stage-2 models and runtime metadata."""

    device: str
    yolo_model: Optional[YOLO]
    yolo_weights_label: str
    yolo_is_finetuned: bool
    classifier_model: Optional[torch.nn.Module]
    classifier_classes: Dict[int, str]
    classifier_img_size: int
    classifier_weights_label: str
    classifier_is_finetuned: bool


def resolve_device(requested: str = "auto") -> str:
    """Pick CUDA if available when device='auto', otherwise CPU."""
    if requested != "auto":
        return requested
    return "cuda" if torch.cuda.is_available() else "cpu"


def _maybe_download_from_s3(local_path: Path, s3_key: str) -> None:
    """Download weights from S3 if configured and not yet present locally."""
    if local_path.exists() or not settings.s3_weights_bucket:
        return
    try:
        import boto3

        local_path.parent.mkdir(parents=True, exist_ok=True)
        s3 = boto3.client("s3", region_name=settings.aws_region)
        logger.info("Downloading s3://%s/%s -> %s", settings.s3_weights_bucket, s3_key, local_path)
        s3.download_file(settings.s3_weights_bucket, s3_key, str(local_path))
    except Exception as exc:
        logger.warning("Could not download weights from S3 (%s): %s", s3_key, exc)


def load_models() -> LoadedModels:
    """Load fine-tuned two-stage weights or fall back to base pretrained models."""
    device = resolve_device(settings.device)
    yolo_path = settings.resolve_path(settings.yolo_weights_path)
    v2_yolo_path = settings.resolve_path("weights/yolo_v2_best.pt")
    if v2_yolo_path.exists() and settings.yolo_weights_path == "weights/yolov8n_plantdoc_best.pt":
        yolo_path = v2_yolo_path

    fallback_yolo_path = settings.resolve_path(settings.fallback_yolo_weights)

    clf_path = settings.resolve_path(settings.classifier_weights_path)
    v2_clf_path = settings.resolve_path("weights/classifier_v2_best.pt")
    if v2_clf_path.exists() and settings.classifier_weights_path == "weights/efficientnet_b0_crop_best.pt":
        clf_path = v2_clf_path

    _maybe_download_from_s3(yolo_path, settings.yolo_weights_path)
    _maybe_download_from_s3(clf_path, settings.classifier_weights_path)

    # 1. Stage-1 YOLOv8 Detector
    yolo_model: Optional[YOLO] = None
    yolo_label = "not_loaded"
    yolo_finetuned = False

    if yolo_path.exists():
        yolo_model = YOLO(str(yolo_path))
        yolo_label = yolo_path.name
        yolo_finetuned = True
    elif fallback_yolo_path.exists():
        yolo_model = YOLO(str(fallback_yolo_path))
        yolo_label = f"{fallback_yolo_path.name} (pretrained fallback)"

    # 2. Stage-2 EfficientNet Classifier
    classifier_model: Optional[torch.nn.Module] = None
    classifier_classes: Dict[int, str] = {}
    classifier_img_size = 224
    clf_label = "not_loaded"
    clf_finetuned = False

    if clf_path.exists():
        checkpoint = torch.load(str(clf_path), map_location=device, weights_only=False)
        class_names = checkpoint.get("class_names", [])
        backbone = checkpoint.get("backbone", settings.classifier_backbone)
        classifier_img_size = int(checkpoint.get("img_size", 224))
        num_classes = len(class_names) if class_names else int(checkpoint.get("num_classes", 10))
        model = timm.create_model(backbone, pretrained=False, num_classes=num_classes)
        model.load_state_dict(checkpoint["model_state_dict"])
        model.to(device).eval()
        classifier_model = model
        classifier_classes = {i: name for i, name in enumerate(class_names)}
        clf_label = clf_path.name
        clf_finetuned = True

    logger.info(
        "Models ready on device=%s | yolo=%s | classifier=%s (img_size=%d)",
        device,
        yolo_label,
        clf_label,
        classifier_img_size,
    )
    return LoadedModels(
        device=device,
        yolo_model=yolo_model,
        yolo_weights_label=yolo_label,
        yolo_is_finetuned=yolo_finetuned,
        classifier_model=classifier_model,
        classifier_classes=classifier_classes,
        classifier_img_size=classifier_img_size,
        classifier_weights_label=clf_label,
        classifier_is_finetuned=clf_finetuned,
    )

