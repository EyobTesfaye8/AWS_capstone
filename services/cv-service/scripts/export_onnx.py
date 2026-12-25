"""Export v2 Two-Stage PyTorch models (YOLOv8s + EfficientNet-B0) to FP32 ONNX and verify parity."""

import json
from pathlib import Path
import numpy as np
import onnxruntime as ort
import timm
import torch
from ultralytics import YOLO

SERVICE_ROOT = Path(__file__).resolve().parents[1]
WEIGHTS_DIR = SERVICE_ROOT / "weights"
OUT_DIR = WEIGHTS_DIR / "onnx"


def export_yolo_onnx(pt_path: Path, out_path: Path, imgsz: int = 640) -> dict:
    """Export YOLOv8s checkpoint to FP32 ONNX (static 1x3x640x640 for minimal RAM)."""
    model = YOLO(str(pt_path))
    exported = Path(
        model.export(
            format="onnx",
            imgsz=imgsz,
            opset=17,
            simplify=True,
            dynamic=False,
            half=False,
        )
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if exported.resolve() != out_path.resolve():
        if out_path.exists():
            out_path.unlink()
        exported.replace(out_path)

    # Parity check against Ultralytics PyTorch forward pass
    dummy = np.random.default_rng(0).random((1, 3, imgsz, imgsz), dtype=np.float32)
    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    in_name = sess.get_inputs()[0].name
    ort_out = sess.run(None, {in_name: dummy})[0]
    with torch.no_grad():
        pt_out = model.model(torch.from_numpy(dummy))[0].cpu().numpy()
    max_diff = float(np.max(np.abs(pt_out - ort_out)))
    print(f"[YOLO ONNX] {out_path.name} ({out_path.stat().st_size / 1e6:.2f} MB) | shape={ort_out.shape} | max_diff={max_diff:.6f}")

    return {
        "input_name": in_name,
        "img_size": imgsz,
        "output_shape": list(ort_out.shape),
        "names": {str(k): str(v) for k, v in model.names.items()},
        "parity_max_abs_diff": round(max_diff, 6),
    }


def export_classifier_onnx(pt_path: Path, out_path: Path) -> dict:
    """Export Stage-2 timm classifier checkpoint to FP32 ONNX and verify numerical parity."""
    ckpt = torch.load(str(pt_path), map_location="cpu", weights_only=False)
    backbone = ckpt.get("backbone", "efficientnet_b0")
    img_size = int(ckpt.get("img_size", 224))
    class_names = list(ckpt.get("class_names", []))
    num_classes = len(class_names) if class_names else int(ckpt["num_classes"])

    model = timm.create_model(backbone, pretrained=False, num_classes=num_classes)
    model.load_state_dict(ckpt["model_state_dict"])
    model.eval()

    dummy_t = torch.randn(1, 3, img_size, img_size, dtype=torch.float32)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        model,
        dummy_t,
        str(out_path),
        export_params=True,
        opset_version=17,
        do_constant_folding=True,
        input_names=["input"],
        output_names=["logits"],
    )

    sess = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
    ort_logits = sess.run(None, {"input": dummy_t.numpy()})[0]
    with torch.no_grad():
        pt_logits = model(dummy_t).numpy()
    max_diff = float(np.max(np.abs(pt_logits - ort_logits)))
    print(f"[CLF ONNX]  {out_path.name} ({out_path.stat().st_size / 1e6:.2f} MB) | shape={ort_logits.shape} | max_diff={max_diff:.6f}")

    return {
        "backbone": backbone,
        "img_size": img_size,
        "class_names": class_names,
        "num_classes": num_classes,
        "field_macro_f1": round(float(ckpt.get("field_macro_f1", 0.0)), 4),
        "parity_max_abs_diff": round(max_diff, 6),
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    yolo_pt = WEIGHTS_DIR / "yolo_v2_best.pt"
    clf_pt = WEIGHTS_DIR / "classifier_v2_best.pt"
    assert yolo_pt.exists(), f"Missing {yolo_pt}"
    assert clf_pt.exists(), f"Missing {clf_pt}"

    yolo_meta = export_yolo_onnx(yolo_pt, OUT_DIR / "yolo_v2_best.onnx", imgsz=640)
    clf_meta = export_classifier_onnx(clf_pt, OUT_DIR / "classifier_v2_best.onnx")

    meta = {
        "version": "v2_onnx_fp32",
        "roi_context_pad": 0.12,
        "yolo": yolo_meta,
        "classifier": clf_meta,
    }
    meta_path = OUT_DIR / "v2_model_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[META] Saved -> {meta_path}")


if __name__ == "__main__":
    main()
