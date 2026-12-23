"""Build YOLO detection dataset (from PlantDoc) and balanced 50/50 ROI classifier dataset (PlantVillage + cropped PlantDoc)."""

import argparse
import csv
import random
import shutil
from pathlib import Path
from typing import Dict, List, Tuple
from PIL import Image

SERVICE_ROOT = Path(__file__).resolve().parents[1]
DATASETS_DIR = SERVICE_ROOT / "datasets"

# Target focus crops/classes supported in PlantDoc + PlantVillage
TARGET_CLASS_MAP: Dict[str, str] = {
    # PlantDoc labels -> canonical folder name
    "tomato early blight leaf": "Tomato_Early_Blight",
    "tomato leaf late blight": "Tomato_Late_Blight",
    "tomato leaf": "Tomato_Healthy",
    "tomato leaf bacterial spot": "Tomato_Bacterial_Spot",
    "tomato leaf mosaic virus": "Tomato_Mosaic_Virus",
    "tomato leaf yellow virus": "Tomato_Yellow_Leaf_Curl_Virus",
    "tomato mold leaf": "Tomato_Leaf_Mold",
    "tomato septoria leaf spot": "Tomato_Septoria_Leaf_Spot",
    "corn leaf blight": "Corn_Blight",
    "corn rust leaf": "Corn_Common_Rust",
    "corn gray leaf spot": "Corn_Gray_Leaf_Spot",
    "potato leaf early blight": "Potato_Early_Blight",
    "potato leaf late blight": "Potato_Late_Blight",
    "potato leaf": "Potato_Healthy",
    "bell_pepper leaf": "Pepper_Healthy",
    "bell_pepper leaf spot": "Pepper_Bacterial_Spot",
    "apple scab leaf": "Apple_Scab",
    "apple rust leaf": "Apple_Cedar_Apple_Rust",
    "apple leaf": "Apple_Healthy",
    # PlantVillage raw/color folder names -> canonical folder name
    "tomato___early_blight": "Tomato_Early_Blight",
    "tomato___late_blight": "Tomato_Late_Blight",
    "tomato___healthy": "Tomato_Healthy",
    "tomato___bacterial_spot": "Tomato_Bacterial_Spot",
    "tomato___tomato_mosaic_virus": "Tomato_Mosaic_Virus",
    "tomato___tomato_yellow_leaf_curl_virus": "Tomato_Yellow_Leaf_Curl_Virus",
    "tomato___leaf_mold": "Tomato_Leaf_Mold",
    "tomato___septoria_leaf_spot": "Tomato_Septoria_Leaf_Spot",
    "corn_(maize)___northern_leaf_blight": "Corn_Blight",
    "corn_(maize)___common_rust_": "Corn_Common_Rust",
    "corn_(maize)___cercospora_leaf_spot gray_leaf_spot": "Corn_Gray_Leaf_Spot",
    "corn_(maize)___healthy": "Corn_Healthy",
    "potato___early_blight": "Potato_Early_Blight",
    "potato___late_blight": "Potato_Late_Blight",
    "potato___healthy": "Potato_Healthy",
    "pepper,_bell___healthy": "Pepper_Healthy",
    "pepper,_bell___bacterial_spot": "Pepper_Bacterial_Spot",
    "apple___apple_scab": "Apple_Scab",
    "apple___cedar_apple_rust": "Apple_Cedar_Apple_Rust",
    "apple___healthy": "Apple_Healthy",
}


def _canonical(raw_name: str) -> str | None:
    return TARGET_CLASS_MAP.get(raw_name.strip().lower())


def prepare_plantdoc_yolo(plantdoc_dir: Path, out_yolo_dir: Path, focus_crops: Tuple[str, ...]) -> Dict[str, List[Path]]:
    """Convert PlantDoc train/test CSV annotations into YOLOv8 format and extract cropped ROIs per class."""
    cropped_by_class: Dict[str, List[Path]] = {}
    crops_out = out_yolo_dir / "cropped_rois"
    if out_yolo_dir.exists():
        shutil.rmtree(out_yolo_dir)

    classes_set = set()
    parsed_splits = {}

    for split_name, csv_name, img_sub in [
        ("train", "train_labels.csv", "TRAIN"),
        ("val", "test_labels.csv", "TEST"),
    ]:
        csv_path = plantdoc_dir / csv_name
        img_dir = plantdoc_dir / img_sub
        if not csv_path.exists() or not img_dir.exists():
            continue

        grouped: Dict[str, List[Tuple[str, int, int, int, int, int, int]]] = {}
        with csv_path.open("r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                canon = _canonical(row["class"])
                if not canon:
                    continue
                if focus_crops and not any(canon.lower().startswith(c) for c in focus_crops):
                    continue
                classes_set.add(canon)
                grouped.setdefault(row["filename"], []).append(
                    (
                        canon,
                        int(row["width"]),
                        int(row["height"]),
                        int(row["xmin"]),
                        int(row["ymin"]),
                        int(row["xmax"]),
                        int(row["ymax"]),
                    )
                )
        parsed_splits[split_name] = (img_dir, grouped)

    class_list = sorted(classes_set)
    class_to_id = {c: idx for idx, c in enumerate(class_list)}

    for split_name, (img_dir, grouped) in parsed_splits.items():
        (out_yolo_dir / "images" / split_name).mkdir(parents=True, exist_ok=True)
        (out_yolo_dir / "labels" / split_name).mkdir(parents=True, exist_ok=True)

        for file_idx, (fname, boxes) in enumerate(grouped.items()):
            src_img = img_dir / fname
            if not src_img.exists():
                continue

            try:
                pil_img = Image.open(src_img).convert("RGB")
                real_w, real_h = pil_img.size
            except Exception:
                continue

            # Sanitize filename so characters like '?' in PlantDoc never break YOLO/Windows paths
            ext = src_img.suffix.lower() if src_img.suffix.lower() in {".jpg", ".jpeg", ".png"} else ".jpg"
            safe_stem = f"{split_name}_{file_idx:05d}"
            dst_img = out_yolo_dir / "images" / split_name / f"{safe_stem}{ext}"
            shutil.copy2(src_img, dst_img)

            label_lines = []
            for idx, (canon, w, h, xmin, ymin, xmax, ymax) in enumerate(boxes):
                w = real_w if w <= 0 else w
                h = real_h if h <= 0 else h
                xmin_c = max(0, min(w - 1, xmin))
                ymin_c = max(0, min(h - 1, ymin))
                xmax_c = max(xmin_c + 1, min(w, xmax))
                ymax_c = max(ymin_c + 1, min(h, ymax))

                xc = ((xmin_c + xmax_c) / 2.0) / w
                yc = ((ymin_c + ymax_c) / 2.0) / h
                bw = (xmax_c - xmin_c) / w
                bh = (ymax_c - ymin_c) / h
                cid = class_to_id[canon]
                label_lines.append(f"{cid} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}")

                # Save +12% context-padded ROI for Stage-2 Classifier (matches live detector)
                bw_px = xmax_c - xmin_c
                bh_px = ymax_c - ymin_c
                pad_w = int(round(bw_px * 0.12))
                pad_h = int(round(bh_px * 0.12))
                px1 = max(0, xmin_c - pad_w)
                py1 = max(0, ymin_c - pad_h)
                px2 = min(w, xmax_c + pad_w)
                py2 = min(h, ymax_c + pad_h)

                roi_dir = crops_out / split_name / canon
                roi_dir.mkdir(parents=True, exist_ok=True)
                roi_path = roi_dir / f"{safe_stem}_box{idx}.jpg"
                pil_img.crop((px1, py1, px2, py2)).save(roi_path, quality=92)
                if split_name == "train":
                    cropped_by_class.setdefault(canon, []).append(roi_path)

            (out_yolo_dir / "labels" / split_name / f"{safe_stem}.txt").write_text(
                "\n".join(label_lines), encoding="utf-8"
            )

    # Write data.yaml for YOLOv8 training
    yaml_lines = [
        f"path: {out_yolo_dir.resolve()}",
        "train: images/train",
        "val: images/val",
        f"nc: {len(class_list)}",
        "names:",
    ] + [f"  {i}: {name}" for i, name in enumerate(class_list)]
    (out_yolo_dir / "data.yaml").write_text("\n".join(yaml_lines) + "\n", encoding="utf-8")
    return cropped_by_class


def prepare_balanced_classifier_dataset(
    plantvillage_color_dir: Path,
    plantdoc_crops_dir: Path,
    out_clf_dir: Path,
    focus_crops: Tuple[str, ...],
    seed: int = 42,
) -> None:
    """Create a ~50/50 balanced Stage-2 classifier dataset (PlantVillage + PlantDoc crops)."""
    rng = random.Random(seed)
    if out_clf_dir.exists():
        shutil.rmtree(out_clf_dir)

    # Gather PlantVillage images per canonical class
    pv_by_class: Dict[str, List[Path]] = {}
    if plantvillage_color_dir.exists():
        for folder in plantvillage_color_dir.iterdir():
            if not folder.is_dir():
                continue
            canon = _canonical(folder.name)
            if not canon:
                continue
            if focus_crops and not any(canon.lower().startswith(c) for c in focus_crops):
                continue
            imgs = [p for p in folder.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"}]
            if imgs:
                pv_by_class[canon] = imgs

    # Gather PlantDoc crops (train and val already separated to prevent data leakage!)
    pd_train_dir = plantdoc_crops_dir / "train"
    pd_val_dir = plantdoc_crops_dir / "val"
    all_classes = sorted(set(pv_by_class.keys()) | ({p.name for p in pd_train_dir.iterdir() if p.is_dir()} if pd_train_dir.exists() else set()))

    summary = []
    for cls in all_classes:
        pd_train_imgs = list((pd_train_dir / cls).glob("*.jpg")) if (pd_train_dir / cls).exists() else []
        pd_val_imgs = list((pd_val_dir / cls).glob("*.jpg")) if (pd_val_dir / cls).exists() else []
        pv_imgs = pv_by_class.get(cls, []).copy()
        rng.shuffle(pv_imgs)

        # Hold out 15% of PlantVillage for extra validation, use up to 800 PlantVillage images per class
        # (nearly full PV for most classes, while capping 4k+ classes so training stays balanced)
        pv_val_n = max(10, int(len(pv_imgs) * 0.15)) if pv_imgs else 0
        pv_val = pv_imgs[:pv_val_n]
        pv_train_pool = pv_imgs[pv_val_n:]
        target_pv_train = min(len(pv_train_pool), 800)
        pv_train = pv_train_pool[:target_pv_train]

        train_dst = out_clf_dir / "train" / cls
        val_dst = out_clf_dir / "val" / cls
        train_dst.mkdir(parents=True, exist_ok=True)
        val_dst.mkdir(parents=True, exist_ok=True)

        for i, p in enumerate(pd_train_imgs):
            shutil.copy2(p, train_dst / f"pd_{i}_{p.name}")
        for i, p in enumerate(pv_train):
            shutil.copy2(p, train_dst / f"pv_{i}_{p.name}")
        for i, p in enumerate(pd_val_imgs):
            shutil.copy2(p, val_dst / f"pdval_{i}_{p.name}")
        # Include PV val only if PlantDoc val is absent for that class so eval stays field-heavy
        if not pd_val_imgs:
            for i, p in enumerate(pv_val[:40]):
                shutil.copy2(p, val_dst / f"pvval_{i}_{p.name}")

        summary.append((cls, len(pd_train_imgs), len(pv_train), len(pd_val_imgs)))

    print("Prepared Two-Stage datasets:")
    for cls, pd_n, pv_n, val_n in summary:
        print(f"  {cls:32s} | train_pd={pd_n:4d} | train_pv={pv_n:4d} | val_field={val_n:3d}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare YOLO + 50/50 Two-Stage Classifier datasets")
    parser.add_argument(
        "--crops",
        nargs="*",
        default=["tomato", "corn", "potato", "pepper", "apple"],
        help="Focus crop prefixes (default: tomato corn potato pepper apple)",
    )
    args = parser.parse_args()

    focus = tuple(c.lower() for c in args.crops)
    plantdoc_dir = DATASETS_DIR / "PlantDoc"
    plantvillage_dir = DATASETS_DIR / "PlantVillage" / "raw" / "color"
    out_yolo = DATASETS_DIR / "yolo_plantdoc"
    out_clf = DATASETS_DIR / "classifier_balanced"

    prepare_plantdoc_yolo(plantdoc_dir, out_yolo, focus)
    prepare_balanced_classifier_dataset(plantvillage_dir, out_yolo / "cropped_rois", out_clf, focus)


if __name__ == "__main__":
    main()

