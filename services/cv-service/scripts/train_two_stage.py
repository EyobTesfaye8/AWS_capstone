"""Train Stage-1 YOLOv8 detector and Stage-2 EfficientNet-B0 classifier locally or on SageMaker."""

import argparse
import os
from pathlib import Path
import shutil
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, transforms
import timm
from ultralytics import YOLO

SERVICE_ROOT = Path(__file__).resolve().parents[1]


def train_yolo(data_yaml: Path, base_weights: Path, out_weights: Path, epochs: int, imgsz: int, batch: int) -> None:
    """Fine-tune YOLOv8n on PlantDoc bounding boxes and export best.pt."""
    weights_arg = str(base_weights) if base_weights.exists() else "yolov8n.pt"
    model = YOLO(weights_arg)
    results = model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        project=str(SERVICE_ROOT / "runs" / "detect"),
        name="plantdoc_yolov8n",
        exist_ok=True,
    )
    best_pt = Path(results.save_dir) / "weights" / "best.pt"
    out_weights.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(best_pt, out_weights)
    print(f"[Stage 1] Saved YOLOv8 weights -> {out_weights}")


def train_classifier(
    data_dir: Path,
    out_weights: Path,
    backbone: str = "efficientnet_b0",
    epochs: int = 12,
    batch: int = 32,
    lr: float = 3e-4,
) -> None:
    """Fine-tune EfficientNet-B0 on balanced PlantVillage + PlantDoc cropped ROIs."""
    device = "cuda" if torch.cuda.is_available() else "cpu"
    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.75, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomVerticalFlip(),
        transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    val_tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    num_workers = 0 if os.name == "nt" else 2
    train_ds = datasets.ImageFolder(str(data_dir / "train"), transform=train_tf)
    val_ds = datasets.ImageFolder(str(data_dir / "val"), transform=val_tf)
    train_loader = DataLoader(train_ds, batch_size=batch, shuffle=True, num_workers=num_workers)
    val_loader = DataLoader(val_ds, batch_size=batch, shuffle=False, num_workers=num_workers)

    model = timm.create_model(backbone, pretrained=True, num_classes=len(train_ds.classes)).to(device)
    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)

    best_acc = -1.0
    out_weights.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        for imgs, labels in train_loader:
            imgs, labels = imgs.to(device), labels.to(device)
            optimizer.zero_grad()
            loss = criterion(model(imgs), labels)
            loss.backward()
            optimizer.step()
            running_loss += loss.item() * imgs.size(0)

        model.eval()
        correct = 0
        total = 0
        with torch.no_grad():
            for imgs, labels in val_loader:
                imgs, labels = imgs.to(device), labels.to(device)
                preds = model(imgs).argmax(dim=1)
                correct += int((preds == labels).sum().item())
                total += labels.size(0)

        val_acc = correct / max(1, total)
        print(f"[Stage 2] Epoch {epoch:02d}/{epochs} | loss={running_loss/len(train_ds):.4f} | val_acc={val_acc:.4f}")
        if val_acc >= best_acc:
            best_acc = val_acc
            torch.save(
                {
                    "backbone": backbone,
                    "class_names": train_ds.classes,
                    "num_classes": len(train_ds.classes),
                    "val_acc": best_acc,
                    "model_state_dict": model.state_dict(),
                },
                str(out_weights),
            )
    print(f"[Stage 2] Best val_acc={best_acc:.4f} -> {out_weights}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Two-Stage Crop Disease Pipeline")
    parser.add_argument("--stage", choices=["all", "yolo", "classifier"], default="all")
    parser.add_argument("--yolo-epochs", type=int, default=35)
    parser.add_argument("--clf-epochs", type=int, default=12)
    parser.add_argument("--batch", type=int, default=8, help="Batch size (8 fits 4GB GTX 1050 Ti safely)")
    args = parser.parse_args()

    if args.stage in ("all", "yolo"):
        train_yolo(
            data_yaml=SERVICE_ROOT / "datasets" / "yolo_plantdoc" / "data.yaml",
            base_weights=SERVICE_ROOT / "weights" / "yolov8n.pt",
            out_weights=SERVICE_ROOT / "weights" / "yolov8n_plantdoc_best.pt",
            epochs=args.yolo_epochs,
            imgsz=640,
            batch=args.batch,
        )
    if args.stage in ("all", "classifier"):
        train_classifier(
            data_dir=SERVICE_ROOT / "datasets" / "classifier_balanced",
            out_weights=SERVICE_ROOT / "weights" / "efficientnet_b0_crop_best.pt",
            epochs=args.clf_epochs,
            batch=max(16, args.batch * 2),
        )


if __name__ == "__main__":
    main()

