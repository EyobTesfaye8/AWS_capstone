"""OpenCV image quality validation gate (FR-CV-01 & FR-CV-02)."""

from dataclasses import dataclass
from typing import Optional, Tuple
import cv2
import numpy as np

from app.core.config import settings
from app.schemas.cv_response import QualityMetrics

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/jpg", "image/png"}
JPEG_MAGIC = b"\xff\xd8\xff"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


@dataclass
class ValidationResult:
    """Internal result containing decoded BGR image when quality passes."""

    passed: bool
    issue: Optional[str]
    metrics: QualityMetrics
    image_bgr: Optional[np.ndarray] = None


def _has_valid_magic_bytes(raw_bytes: bytes) -> bool:
    return raw_bytes.startswith(JPEG_MAGIC) or raw_bytes.startswith(PNG_MAGIC)


def validate_image_bytes(
    raw_bytes: bytes,
    content_type: Optional[str] = None,
    min_blur: Optional[float] = None,
    min_brightness: Optional[float] = None,
    max_brightness: Optional[float] = None,
    min_width: Optional[int] = None,
    min_height: Optional[int] = None,
    max_size_mb: Optional[int] = None,
) -> ValidationResult:
    """Validate file format, size, resolution, blur (Laplacian), and exposure."""
    blur_thresh = settings.min_blur_laplacian if min_blur is None else min_blur
    bright_low = settings.min_brightness if min_brightness is None else min_brightness
    bright_high = settings.max_brightness if max_brightness is None else max_brightness
    width_min = settings.min_image_width if min_width is None else min_width
    height_min = settings.min_image_height if min_height is None else min_height
    size_limit = (settings.max_file_size_mb if max_size_mb is None else max_size_mb) * 1024 * 1024

    file_size = len(raw_bytes)
    if file_size == 0:
        return ValidationResult(
            passed=False,
            issue="Uploaded file is empty. Please capture a clear JPEG or PNG crop photo.",
            metrics=QualityMetrics(file_size_bytes=0),
        )

    if file_size > size_limit:
        return ValidationResult(
            passed=False,
            issue=f"Image exceeds {size_limit // (1024 * 1024)} MB limit. Please upload a smaller JPEG or PNG photo.",
            metrics=QualityMetrics(file_size_bytes=file_size),
        )

    if content_type and content_type.lower() not in ALLOWED_CONTENT_TYPES:
        return ValidationResult(
            passed=False,
            issue="Unsupported image format. Please upload a JPEG or PNG image.",
            metrics=QualityMetrics(file_size_bytes=file_size),
        )

    if not _has_valid_magic_bytes(raw_bytes):
        return ValidationResult(
            passed=False,
            issue="Invalid or corrupted image file. Only JPEG and PNG images are supported.",
            metrics=QualityMetrics(file_size_bytes=file_size),
        )

    np_buf = np.frombuffer(raw_bytes, dtype=np.uint8)
    image_bgr = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
    if image_bgr is None:
        return ValidationResult(
            passed=False,
            issue="Could not decode image. Please retake the photo in JPEG or PNG format.",
            metrics=QualityMetrics(file_size_bytes=file_size),
        )

    height, width = image_bgr.shape[:2]
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    mean_brightness = float(gray.mean())

    metrics = QualityMetrics(
        width=width,
        height=height,
        blur_laplacian=round(blur_score, 2),
        mean_brightness=round(mean_brightness, 2),
        file_size_bytes=file_size,
    )

    issues = []
    if width < width_min or height < height_min:
        issues.append(
            f"Resolution is too low ({width}x{height}). Move closer so the photo is at least {width_min}x{height_min}px."
        )
    if blur_score < blur_thresh:
        issues.append(
            "Image is too blurry. Hold the camera steady about 20cm from the leaf and tap to focus."
        )
    if mean_brightness < bright_low:
        issues.append("Image is too dark. Move into brighter natural light and avoid heavy shadows.")
    elif mean_brightness > bright_high:
        issues.append("Image is overexposed. Avoid harsh direct glare on the leaf surface.")

    if issues:
        return ValidationResult(
            passed=False,
            issue=" ".join(issues),
            metrics=metrics,
            image_bgr=None,
        )

    return ValidationResult(
        passed=True,
        issue=None,
        metrics=metrics,
        image_bgr=image_bgr,
    )


def compute_metrics_only(image_bgr: np.ndarray) -> Tuple[float, float]:
    """Utility helper returning (blur_laplacian, mean_brightness) for a BGR array."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(gray, cv2.CV_64F).var()), float(gray.mean())

