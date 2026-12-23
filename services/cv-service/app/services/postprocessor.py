"""Postprocessing utilities: severity estimation, sorting, and escalation check."""

from typing import List, Optional, Tuple
from app.core.config import settings
from app.schemas.cv_response import PredictionItem


def _union_area_approx(boxes: List[List[int]], image_shape: Tuple[int, int]) -> float:
    """Compute pixel union area of bounding boxes using a boolean mask (exact overlap handling)."""
    height, width = image_shape
    if height <= 0 or width <= 0 or not boxes:
        return 0.0

    import numpy as np

    mask = np.zeros((height, width), dtype=bool)
    for x1, y1, x2, y2 in boxes:
        cx1 = max(0, min(width, int(x1)))
        cy1 = max(0, min(height, int(y1)))
        cx2 = max(0, min(width, int(x2)))
        cy2 = max(0, min(height, int(y2)))
        if cx2 > cx1 and cy2 > cy1:
            mask[cy1:cy2, cx1:cx2] = True
    return float(mask.sum())


def compute_severity_pct(
    predictions: List[PredictionItem],
    image_shape: Tuple[int, int],
) -> float:
    """Estimate % of image area covered by non-healthy lesion boxes."""
    height, width = image_shape
    total_pixels = float(height * width)
    if total_pixels <= 0 or not predictions:
        return 0.0

    diseased_boxes = [p.bbox for p in predictions if p.category != "healthy"]
    if not diseased_boxes:
        return 0.0

    infected_pixels = _union_area_approx(diseased_boxes, image_shape)
    pct = (infected_pixels / total_pixels) * 100.0
    return round(min(100.0, max(0.0, pct)), 2)


def postprocess_predictions(
    predictions: List[PredictionItem],
    image_shape: Tuple[int, int],
    escalation_threshold: Optional[float] = None,
) -> Tuple[List[PredictionItem], float, bool]:
    """Sort predictions descending by confidence, compute severity %, and flag escalation."""
    threshold = (
        settings.escalation_threshold
        if escalation_threshold is None
        else escalation_threshold
    )
    sorted_preds = sorted(predictions, key=lambda p: p.confidence, reverse=True)
    severity_pct = compute_severity_pct(sorted_preds, image_shape)

    if not sorted_preds:
        return sorted_preds, severity_pct, True

    top_conf = sorted_preds[0].confidence
    needs_escalation = top_conf < threshold
    return sorted_preds, severity_pct, needs_escalation

