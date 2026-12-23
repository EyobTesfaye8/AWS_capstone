"""Unit tests for OpenCV image quality validation gate (FR-CV-01 & FR-CV-02)."""

import cv2
import numpy as np

from app.services.image_validator import validate_image_bytes


def _encode_png(image_bgr: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image_bgr)
    assert ok
    return buf.tobytes()


def _sharp_textured_leaf_image(width: int = 400, height: int = 400) -> np.ndarray:
    rng = np.random.default_rng(42)
    img = rng.integers(85, 165, size=(height, width, 3), dtype=np.uint8)
    # Add crisp high-contrast edges simulating leaf veins/lesions
    cv2.rectangle(img, (80, 80), (320, 320), (30, 140, 40), 3)
    cv2.circle(img, (200, 200), 45, (40, 60, 160), -1)
    cv2.line(img, (60, 200), (340, 200), (200, 230, 190), 2)
    return img


def test_sharp_well_lit_image_passes():
    raw = _encode_png(_sharp_textured_leaf_image())
    res = validate_image_bytes(raw, content_type="image/png")
    assert res.passed is True
    assert res.issue is None
    assert res.image_bgr is not None
    assert res.metrics.width == 400
    assert res.metrics.height == 400


def test_blurry_image_rejected():
    flat = np.full((400, 400, 3), 120, dtype=np.uint8)
    raw = _encode_png(flat)
    res = validate_image_bytes(raw, content_type="image/png")
    assert res.passed is False
    assert "blurry" in res.issue.lower()
    assert res.image_bgr is None


def test_dark_underexposed_image_rejected():
    dark = _sharp_textured_leaf_image()
    dark = (dark * 0.08).astype(np.uint8)
    raw = _encode_png(dark)
    res = validate_image_bytes(raw, content_type="image/png")
    assert res.passed is False
    assert "dark" in res.issue.lower()


def test_low_resolution_image_rejected():
    small = _sharp_textured_leaf_image(width=120, height=120)
    raw = _encode_png(small)
    res = validate_image_bytes(raw, content_type="image/png")
    assert res.passed is False
    assert "resolution" in res.issue.lower()


def test_invalid_file_bytes_rejected():
    res = validate_image_bytes(b"not-an-image-at-all", content_type="image/jpeg")
    assert res.passed is False
    assert res.issue is not None

