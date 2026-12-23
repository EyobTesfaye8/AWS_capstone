"""Evaluate Stage-1 YOLOv8 (mAP@50, Precision, Recall) and Stage-2 Classifier (F1, Confusion Matrix)."""

import json
from pathlib import Path
import matplotlib.pyplot as plt
import numpy as np
from sklearn.metrics import classification_report, confusion_matrix, f1_score
import torch
from torch.utils.data import DataLoader
from torchvision import datasets, transforms
import timm
from ultralytics import YOLO

SERVICE_ROOT = Path(__file__).resolve().parents[1]


def evaluate_yolo(weights_path: Path, data_yaml: Path) -> dict:
    """Run Ultralytics validation and return mAP@50, mAP@50-95, precision, recall."""
    if not weights_path.exists() or not data_yaml.exists():
        return {"status": "skipped", "reason": "Missing YOLO weights or data.yaml"}

    model = YOLO(str(weights_path))
    metrics = model.val(data=str(data_yaml), split="val", verbose=False)
    return {
        "mAP50": round(float(metrics.box.map50), 4),
        "mAP50_95": round(float(metrics.box.map), 4),
        "precision": round(float(metrics.box.mp), 4),
        "recall": round(float(metrics.box.mr), 4),
    }


def evaluate_classifier(weights_path: Path, val_dir: Path, report_dir: Path) -> dict:
    """Evaluate Stage-2 classifier and save confusion matrix PNG + macro F1."""
    if not weights_path.exists() or not val_dir.exists():
        return {"status": "skipped", "reason": "Missing classifier weights or val dataset"}

    device = "cuda" if torch.cuda.is_available() else "cpu"
    ckpt = torch.load(str(weights_path), map_location=device, weights_only=False)
    classes = ckpt["class_names"]
    model = timm.create_model(ckpt.get("backbone", "efficientnet_b0"), pretrained=False, num_classes=len(classes))
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(device).eval()

    tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    ds = datasets.ImageFolder(str(val_dir), transform=tf)
    loader = DataLoader(ds, batch_size=32, shuffle=False)

    y_true, y_pred = [], []
    with torch.no_grad():
        for imgs, labels in loader:
            preds = model(imgs.to(device)).argmax(dim=1).cpu().tolist()
            y_true.extend(labels.tolist())
            y_pred.extend(preds)

    macro_f1 = float(f1_score(y_true, y_pred, average="macro"))
    weighted_f1 = float(f1_score(y_true, y_pred, average="weighted"))
    cm = confusion_matrix(y_true, y_pred)

    report_dir.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(9, 8))
    im = ax.imshow(cm, cmap="Blues")
    ax.figure.colorbar(im, ax=ax)
    ax.set(
        xticks=np.arange(len(ds.classes)),
        yticks=np.arange(len(ds.classes)),
        xticklabels=ds.classes,
        yticklabels=ds.classes,
        ylabel="True Label",
        xlabel="Predicted Label",
        title="Stage-2 Classifier Confusion Matrix (Field Eval)",
    )
    plt.setp(ax.get_xticklabels(), rotation=45, ha="right", fontsize=8)
    plt.setp(ax.get_yticklabels(), fontsize=8)
    fig.tight_layout()
    cm_path = report_dir / "confusion_matrix.png"
    fig.savefig(cm_path, dpi=150)
    plt.close(fig)

    rep_text = classification_report(y_true, y_pred, target_names=ds.classes, zero_division=0)
    (report_dir / "classification_report.txt").write_text(rep_text, encoding="utf-8")

    return {
        "macro_f1": round(macro_f1, 4),
        "weighted_f1": round(weighted_f1, 4),
        "samples": len(y_true),
        "confusion_matrix_png": str(cm_path),
    }


def main() -> None:
    report_dir = SERVICE_ROOT / "runs" / "eval"
    report_dir.mkdir(parents=True, exist_ok=True)

    summary = {
        "stage1_yolo": evaluate_yolo(
            SERVICE_ROOT / "weights" / "yolov8n_plantdoc_best.pt",
            SERVICE_ROOT / "datasets" / "yolo_plantdoc" / "data.yaml",
        ),
        "stage2_classifier": evaluate_classifier(
            SERVICE_ROOT / "weights" / "efficientnet_b0_crop_best.pt",
            SERVICE_ROOT / "datasets" / "classifier_balanced" / "val",
            report_dir,
        ),
    }
    out_json = report_dir / "metrics_summary.json"
    out_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()

