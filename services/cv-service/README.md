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
   ▼  3. Stage 2: EfficientNet Classifier (+12% Context ROI Padding)
   │     • Expands each YOLO box by +12% on all sides so leaf margins & halos aren't clipped
   │     • Crops ROI and runs fine-tuned EfficientNet (trained on PlantVillage + PlantDoc ROIs)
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
| `POST /predict` *(alias `/validate-and-predict`)* | Runs OpenCV quality gate + Two-Stage inference and returns the full SRS JSON contract. |

#### Example `/predict` Response

```json
{
  "quality_passed": true,
  "quality_issue": null,
  "crop": "tomato",
  "severity_pct": 18.4,
  "needs_expert_escalation": false,
  "model_mode": "two_stage_finetuned",
  "metrics": {
    "width": 1280,
    "height": 960,
    "blur_laplacian": 182.4,
    "mean_brightness": 118.2,
    "file_size_bytes": 412904
  },
  "predictions": [
    {
      "label": "Early Blight",
      "category": "fungal",
      "confidence": 0.89,
      "bbox": [158, 90, 226, 146]
    }
  ]
}
```

---

## 2. Version 1 Baseline Results (`experiments/v1_baseline`)

Trained via [train_two_stage_colab_kaggle.ipynb](notebooks/train_two_stage_colab_kaggle.ipynb) on **Tomato + Maize (13 classes)** using **PlantDoc** (bounding boxes) + **50/50 balanced PlantVillage + PlantDoc ROIs**.

### Stage 1: YOLOv8n Detector (`PlantDoc` Validation Split)

| Metric | Score |
| :--- | :---: |
| **mAP@50** | `0.5598` |
| **mAP@50-95** | `0.4129` |
| **Precision** | `0.5932` |
| **Recall** | `0.5193` |

### Stage 2: EfficientNet-B0 Classifier (`298` Validation Samples)

- **Overall Accuracy:** `74%` (`0.74`)
- **Macro F1:** `0.6782`
- **Weighted F1:** `0.7391`

![Stage-2 EfficientNet v1 Confusion Matrix](experiments/v1_baseline/confusion_matrix.png)

#### Per-Class Breakdown ([classification_report.txt](experiments/v1_baseline/classification_report.txt))

| Class | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| `Corn_Blight` | 0.78 | 0.58 | 0.67 | 12 |
| `Corn_Common_Rust` | 0.91 | 1.00 | 0.95 | 10 |
| `Corn_Gray_Leaf_Spot` | 0.33 | 0.50 | 0.40 | 4 |
| `Corn_Healthy` *(PV fallback)* | 1.00 | 1.00 | 1.00 | 40 |
| `Tomato_Bacterial_Spot` | 0.27 | 0.29 | 0.28 | 14 |
| `Tomato_Early_Blight` | 0.78 | 0.74 | 0.76 | 19 |
| `Tomato_Healthy` | 0.53 | 0.59 | 0.56 | 27 |
| `Tomato_Late_Blight` | 0.50 | 0.71 | 0.59 | 14 |
| `Tomato_Leaf_Mold` | 0.58 | 0.44 | 0.50 | 16 |
| `Tomato_Mosaic_Virus` | 0.65 | 0.56 | 0.60 | 36 |
| `Tomato_Septoria_Leaf_Spot` | 0.78 | 0.75 | 0.77 | 24 |
| `Tomato_Spider_Mites` *(PV fallback)* | 1.00 | 1.00 | 1.00 | 40 |
| `Tomato_Yellow_Leaf_Curl_Virus` | 0.74 | 0.76 | 0.75 | 42 |

### Confidence Threshold Calibration Sweep (`0.70` Escalation Gate)

| Confidence Threshold | Accepted Accuracy | Escalation Rate (%) |
| :---: | :---: | :---: |
| `0.50` | `76.33%` | `5.03%` |
| `0.60` | `76.47%` | `8.72%` |
| `0.65` | `77.10%` | `12.08%` |
| **`0.70` (Default)** | **`78.04%`** | **`14.43%`** |
| `0.75` | `79.76%` | `17.11%` |
| `0.80` | `81.25%` | `19.46%` |
| `0.85` | `83.63%` | `24.16%` |

### Key Takeaways from v1 → Planned Fixes in v2

1. **Lab Fallback Inflation:** `Corn_Healthy` and `Tomato_Spider_Mites` had no PlantDoc test images, so v1 evaluated them on easy PlantVillage lab photos (`1.00` F1). **v2 reports Real-Field PlantDoc F1 separately** and drops `Tomato_Spider_Mites` (only 2 PlantDoc train boxes).
2. **Class Imbalance & Tight Crops:** `Tomato_Bacterial_Spot` (`F1 = 0.28`) and `Corn_Gray_Leaf_Spot` (`F1 = 0.40`) suffered from tight bounding boxes and fewer samples. **v2 adds +12% ROI context padding**, increases PlantVillage data up to **`800` images/class** with a **`2×` field `WeightedRandomSampler`**, uses **class-weighted CrossEntropy + label smoothing (`0.1`)**, and benchmarks **`yolov8n` vs `yolov8s`** + **`efficientnet_b0` (`224px`) vs `efficientnet_b2` (`260px`) vs `resnet50`**.

---

## 3. Running Training & Service Locally

### Run v2 Training (Kaggle Notebooks or Google Colab)
If Google Colab hits free GPU limits, upload [train_two_stage_v2_colab_kaggle.ipynb](notebooks/train_two_stage_v2_colab_kaggle.ipynb) to **Kaggle Notebooks** (`30 hrs/week` free `GPU T4 x2` or `P100` with `Internet` enabled) and click **Run All**. Extract the resulting `.pt` files into `services/cv-service/weights/`.

### Local FastAPI & Docker Commands

```bash
# Local Python run (from services/cv-service)
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

# Run unit & API tests
pytest

# Docker build & run
docker build -t agri-cv-service .
docker run -p 8001:8001 agri-cv-service
```

### Training & Evaluation Scripts (Local GPU or Amazon SageMaker)

```bash
python scripts/prepare_datasets.py --crops tomato corn potato pepper apple
python scripts/train_two_stage.py --stage all --yolo-epochs 55 --clf-epochs 18 --batch 8
python scripts/evaluate_model.py
python scripts/calibrate_confidence.py
```
