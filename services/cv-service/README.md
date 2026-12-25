# Member 1 — Computer Vision & Quality Gate (`services/cv-service`)

Microservice for **crop image quality validation** and **Two-Stage Crop Disease Detection & Localization** matching [cv_response.schema.json](../../contracts/cv_response.schema.json).

---

## 1. How the CV Service Works

```text
Uploaded Leaf Photo (JPEG/PNG <= 10 MB)
   │
   ▼  1. OpenCV Quality Gate (app/services/image_validator.py)
   │     • Magic bytes + decode check
   │     • Resolution >= 224x224
   │     • Blur check (Laplacian variance >= 75.0)
   │     • Brightness check (40.0 <= mean <= 235.0)
   │     └─► Fails? Return quality_passed=false + retake tip ($0 ML/LLM cost)
   │
   ▼  2. Stage 1: YOLOv8 Detector (app/services/detector.py)
   │     • Fine-tuned on PlantDoc real-world outdoor bounding boxes
   │     • Outputs [x_min, y_min, x_max, y_max] around affected leaves
   │     • Skips tiny noisy boxes (< 24px)
   │
   ▼  3. Stage 2: EfficientNet Classifier (+12% Context ROI Padding + Crop-Hint Masking)
   │     • Expands each YOLO box by +12% on all sides so leaf margins & halos aren't clipped
   │     • Crops ROI and runs fine-tuned EfficientNet (PlantVillage + PlantDoc ROIs)
   │     • Optional crop_hint logit masking restricts predictions to the requested crop
   │     • Blends confidence: (0.35 * yolo_conf) + (0.65 * clf_conf)
   │
   ▼  4. Postprocessing & Guardrails (app/services/postprocessor.py)
         • Computes non-overlapping infected area % (severity_pct)
         • Sorts predictions descending by confidence
         • Sets needs_expert_escalation = true if top confidence < 0.70
```

### API Endpoints

| Method & Path | Purpose |
| :--- | :--- |
| `GET /health` | Returns compute device (`cpu`/`cuda`), loaded YOLO & Classifier filenames, and readiness status. |
| `POST /validate` | Runs only the OpenCV quality gate (`blur_laplacian`, `mean_brightness`, `width`, `height`). |
| `POST /predict` *(alias `/validate-and-predict`)* | Runs OpenCV quality gate + Two-Stage inference (accepts both `file` and `image` multipart fields). |

---

## 2. Hosted Model Weights

Trained v2 weights are hosted publicly on **Hugging Face Hub (Model Repo)**:
- **Repo:** https://huggingface.co/AbelaTT/agri-cv-models
  - `v2/yolo_v2_best.pt` (`yolov8s`, 22.5 MB)
  - `v2/classifier_v2_best.pt` (`efficientnet_b0 @ 224px`, 16.4 MB)

---

## 3. Experiment Versions (v1 vs v2)

| Version | Notebook | Scope | Stage 1 (YOLO) | Stage 2 (Classifier) |
| :--- | :--- | :--- | :--- | :--- |
| **v1 (Baseline)** | [train_two_stage_colab_kaggle.ipynb](notebooks/train_two_stage_colab_kaggle.ipynb) | Tomato + Maize (13 classes) | `yolov8n`: `mAP@50 = 0.5598`, `mAP@50-95 = 0.4129`, `R = 0.5193` | `efficientnet_b0`: `Macro F1 = 0.6782` *(included 80 easy PV lab fallback images)*; 11 shared field Weighted F1 = `0.6443` |
| **v2 (5-Crop Tuned)** | [train_two_stage_v2_colab_kaggle.ipynb](notebooks/train_two_stage_v2_colab_kaggle.ipynb) | Tomato, Maize, Potato, Bell Pepper, Apple (18 field classes) | `yolov8s`: `mAP@50 = 0.5680`, `mAP@50-95 = 0.4329`, `R = 0.5411`, **Class-Agnostic Box Recall = `83.28%`** | `efficientnet_b0` (`224px`) beat `b2` (`260px`): **Pure Field** `Macro F1 = 0.6038`, `Weighted F1 = 0.6439` (`305` samples); **With lab fallback** `Weighted F1 = 0.7041` (`367` samples); 11 shared field Weighted F1 = **`0.6530`** |

### Version 2 Real-Field Confusion Matrix (`305` Pure PlantDoc Crops)

![Stage-2 EfficientNet v2 Real-Field Confusion Matrix](experiments/v2_baseline/v2_confusion_matrix.png)

### Version 2 Stage-1 `yolov8s` Validation Predictions

![Stage-1 YOLOv8s Validation Predictions](experiments/v2_baseline/yolo_val_batch0_pred.jpg)

### Version 2 Real-Field Confidence Calibration Sweep

| Threshold | Accepted Accuracy | Escalation Rate (%) |
| :---: | :---: | :---: |
| `0.50` | `74.06%` | `30.49%` |
| `0.60` | `76.19%` | `38.03%` |
| `0.65` | `75.60%` | `44.92%` |
| **`0.70` (Default)** | **`77.33%`** | **`50.82%`** *(higher due to `label_smoothing=0.1`)* |
| `0.75` | `76.69%` | `56.39%` |
| `0.80` | `77.78%` | `64.59%` |
| `0.85` | `84.34%` | `72.79%` |

---

## 4. Running Locally & With Docker

```bash
# Local Python run (from services/cv-service)
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

# Run unit & API tests
pytest

# Docker build & run
docker build -t agri-cv-service .
docker run -p 8001:8001 agri-cv-service
```

Note: `weights_loader.py` automatically prefers `weights/yolo_v2_best.pt` and `weights/classifier_v2_best.pt` if present.
