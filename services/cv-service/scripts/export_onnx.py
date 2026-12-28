"""Export Two-Stage PyTorch checkpoints (YOLOv8 + timm classifier) to FP32 ONNX with parity verification."""

import argparse
import json
from pathlib import Path
import numpy as np
import onnxruntime as ort
import timm
import torch
from ultralytics import YOLO

SERVICE_ROOT = Path(__file__).resolve().parents[1]
WEIGHTS_DIR = SERVICE_ROOT / "weights"


def export_yolo_onnx(pt_path: Path, out_path: Path, imgsz: int = 640) -> dict:
    """Export YOLOv8 checkpoint to FP32 ONNX (static 1x3x640x640 for predictable RAM)."""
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

    # Numerical parity check against Ultralytics PyTorch forward pass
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
        "crop_of_class": ckpt.get("crop_of_class", {}),
        "field_macro_f1": round(float(ckpt.get("field_macro_f1", 0.0)), 4),
        "parity_max_abs_diff": round(max_diff, 6),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Two-Stage PyTorch CV models to ONNX.")
    parser.add_argument("--version", default="v4", help="Version tag (e.g. v2, v4).")
    parser.add_argument("--yolo", default=str(WEIGHTS_DIR / "yolo_v2_best.pt"))
    parser.add_argument("--clf", default=str(WEIGHTS_DIR / "classifier_v2_best.pt"))
    parser.add_argument("--out-dir", default=str(WEIGHTS_DIR / "onnx"))
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--temperature", type=float, default=1.0, help="Post-hoc temperature scaling T.")
    parser.add_argument("--roi-pad", type=float, default=0.12)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    yolo_pt = Path(args.yolo)
    clf_pt = Path(args.clf)
    assert yolo_pt.exists(), f"Missing {yolo_pt}"
    assert clf_pt.exists(), f"Missing {clf_pt}"

    ver = args.version
    yolo_name = f"yolo_{ver}_best.onnx"
    clf_name = f"classifier_{ver}_best.onnx"
    meta_name = f"{ver}_model_meta.json"

    yolo_meta = export_yolo_onnx(yolo_pt, out_dir / yolo_name, imgsz=args.imgsz)
    clf_meta = export_classifier_onnx(clf_pt, out_dir / clf_name)

    meta = {
        "version": f"{ver}_onnx_fp32",
        "roi_context_pad": float(args.roi_pad),
        "temperature_scaling_T": float(args.temperature),
        "yolo_file": yolo_name,
        "classifier_file": clf_name,
        "yolo": yolo_meta,
        "classifier": clf_meta,
    }
    meta_path = out_dir / meta_name
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[META] Saved -> {meta_path}")


if __name__ == "__main__":
    main()
