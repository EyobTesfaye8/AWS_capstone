"""Integration tests for FastAPI /health, /validate, and /predict endpoints."""

from types import SimpleNamespace
import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.main import app
from app.models_loader.weights_loader import LoadedModels


class _FakeBox:
    def __init__(self, xyxy, cls_id, conf):
        import torch

        self.xyxy = [torch.tensor(xyxy, dtype=torch.float32)]
        self.cls = [torch.tensor(cls_id)]
        self.conf = [torch.tensor(conf)]


class _FakeYolo:
    names = {0: "Tomato_Early_Blight"}

    def predict(self, **kwargs):
        return [SimpleNamespace(boxes=[_FakeBox([50, 50, 150, 150], 0, 0.89)])]


def _sharp_png_bytes() -> bytes:
    rng = np.random.default_rng(7)
    img = rng.integers(80, 170, size=(300, 300, 3), dtype=np.uint8)
    cv2.rectangle(img, (40, 40), (260, 260), (20, 140, 40), 3)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_health_and_predict_endpoints():
    app.state.models = LoadedModels(
        device="cpu",
        yolo_model=_FakeYolo(),
        yolo_weights_label="fake_yolo.pt",
        yolo_is_finetuned=True,
        classifier_model=None,
        classifier_classes={},
        classifier_img_size=224,
        classifier_weights_label="not_loaded",
        classifier_is_finetuned=False,
    )

    client = TestClient(app)

    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["yolo_loaded"] is True

    # Blurry photo is rejected before YOLO runs
    flat = np.full((300, 300, 3), 128, dtype=np.uint8)
    ok, flat_buf = cv2.imencode(".png", flat)
    assert ok
    r_blur = client.post("/predict", files={"file": ("blur.png", flat_buf.tobytes(), "image/png")})
    assert r_blur.status_code == 200
    assert r_blur.json()["quality_passed"] is False
    assert r_blur.json()["predictions"] == []

    # Sharp photo passes OpenCV and returns SRS JSON contract (supports both 'file' and 'image' form keys)
    for field_name in ("file", "image"):
        r_ok = client.post("/predict", files={field_name: ("leaf.png", _sharp_png_bytes(), "image/png")})
        assert r_ok.status_code == 200
        body = r_ok.json()
        assert body["quality_passed"] is True
        assert body["crop"] == "tomato"
        assert body["needs_expert_escalation"] is False
        assert body["severity_pct"] > 0.0
        assert body["predictions"][0]["label"] == "Early Blight"
        assert body["predictions"][0]["bbox"] == [50, 50, 150, 150]

