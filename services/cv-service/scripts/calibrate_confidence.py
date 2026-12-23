"""Calibrate confidence threshold (default 0.70) to balance precision vs. agronomist escalation rate."""

import json
from pathlib import Path
import numpy as np
import torch
from torch.utils.data import DataLoader
from torchvision import datasets, transforms
import timm

SERVICE_ROOT = Path(__file__).resolve().parents[1]


def calibrate(weights_path: Path, val_dir: Path) -> dict:
    """Sweep confidence thresholds [0.50 .. 0.90] and measure accepted accuracy vs escalation %."""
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

    confs, correct = [], []
    with torch.no_grad():
        for imgs, labels in loader:
            probs = torch.softmax(model(imgs.to(device)), dim=1)
            max_p, preds = torch.max(probs, dim=1)
            confs.extend(max_p.cpu().tolist())
            correct.extend((preds.cpu() == labels).tolist())

    confs_arr = np.array(confs)
    correct_arr = np.array(correct)
    sweep = []
    for thresh in [0.50, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85]:
        accepted = confs_arr >= thresh
        n_acc = int(accepted.sum())
        acc_on_accepted = float(correct_arr[accepted].mean()) if n_acc > 0 else 0.0
        escalation_pct = float((~accepted).mean() * 100.0)
        sweep.append({
            "threshold": thresh,
            "accepted_accuracy": round(acc_on_accepted, 4),
            "escalation_rate_pct": round(escalation_pct, 2),
            "accepted_samples": n_acc,
        })

    return {"total_samples": len(confs_arr), "threshold_sweep": sweep}


if __name__ == "__main__":
    result = calibrate(
        SERVICE_ROOT / "weights" / "efficientnet_b0_crop_best.pt",
        SERVICE_ROOT / "datasets" / "classifier_balanced" / "val",
    )
    print(json.dumps(result, indent=2))

