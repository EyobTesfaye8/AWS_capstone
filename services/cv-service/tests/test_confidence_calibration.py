"""Unit tests for severity % calculation, label mapping, and 0.70 escalation gating."""

from app.schemas.cv_response import PredictionItem
from app.services.label_mapper import map_raw_label
from app.services.postprocessor import compute_severity_pct, postprocess_predictions


def test_label_mapper_normalizes_plantvillage_and_plantdoc():
    crop, label, cat = map_raw_label("Tomato___Early_blight")
    assert crop == "tomato"
    assert label == "Early Blight"
    assert cat == "fungal"

    crop2, label2, cat2 = map_raw_label("Corn_Common_Rust")
    assert crop2 == "maize"
    assert label2 == "Common Rust"
    assert cat2 == "fungal"


def test_severity_handles_overlapping_boxes_without_exceeding_100():
    preds = [
        PredictionItem(label="Early Blight", category="fungal", confidence=0.91, bbox=[0, 0, 50, 50]),
        PredictionItem(label="Early Blight", category="fungal", confidence=0.84, bbox=[25, 0, 75, 50]),
    ]
    # Union of [0..50] and [25..75] on height 50 inside 100x100 = 75*50 = 3750 / 10000 = 37.5%
    pct = compute_severity_pct(preds, image_shape=(100, 100))
    assert pct == 37.5


def test_healthy_leaves_have_zero_severity():
    preds = [
        PredictionItem(label="Healthy", category="healthy", confidence=0.95, bbox=[10, 10, 90, 90]),
    ]
    sorted_preds, severity, escalate = postprocess_predictions(preds, (100, 100), escalation_threshold=0.70)
    assert severity == 0.0
    assert escalate is False
    assert sorted_preds[0].confidence == 0.95


def test_low_confidence_triggers_escalation():
    preds = [
        PredictionItem(label="Early Blight", category="fungal", confidence=0.48, bbox=[10, 10, 50, 50]),
    ]
    _, _, escalate = postprocess_predictions(preds, (100, 100), escalation_threshold=0.70)
    assert escalate is True

