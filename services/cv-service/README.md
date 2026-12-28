# Member 1 — Computer Vision & Quality Gate (`services/cv-service`)

Microservice for **crop image quality validation** and **Two-Stage Crop Disease Detection, Localization & Safety Gating**, matching [cv_response.schema.json](../../contracts/cv_response.schema.json).

**Final Model (`v4`):** **8 crops, 32 classes** (`apple`, `bean`, `coffee`, `corn`/`maize`, `pepper`, `potato`, `tomato`, `wheat`) — trained on **58,745 images** across **13 verified open-source research institutions** (`50.6%` real-field outdoor photos, `49.4%` PlantVillage).

---

## 1. System Architecture & Inference Flow

```text
Uploaded Leaf Photo (JPEG/PNG <= 10 MB)
   │
   ▼  1. OpenCV Quality Gate (app/services/image_validator.py)
   │     • Magic bytes + decode check (rejects corrupted/spoofed files)
   │     • Resolution >= 224x224
   │     • Blur check (Laplacian variance >= 75.0)
   │     • Brightness check (40.0 <= mean <= 235.0)
   │     └─► Fails? Return quality_passed=false + retake tip ($0 ML/LLM cost)
   │
   ▼  2. Stage 1: Hybrid YOLOv8m Detector (yolo_v4_best.onnx — 103.7 MB FP32)
   │     • Fine-tuned on ALL PlantDoc boxes (19 target disease classes + 'other_leaf')
   │     • Outputs pixel boxes [x_min, y_min, x_max, y_max] around affected leaves
   │     • Ignores 'other_leaf' when target-crop boxes are present; skips boxes < 24px
   │
   ▼  3. Stage 2: ConvNeXt-Tiny Classifier (classifier_v4_best.onnx — 111.5 MB FP32)
   │     • Expands each YOLO box by +12% context padding so leaf margins aren't clipped
   │     • Runs ConvNeXt-Tiny @ 288px over 32 classes across 8 crops
   │     • Applies post-hoc Temperature Scaling (T = 0.7815 -> ECE 0.0222!)
   │     • Optional crop_hint logit masking restricts predictions to the farmer's crop
   │     • Optional late fusion with Stage-1 YOLO probabilities (default w = 0.10)
   │
   ▼  4. Postprocessing & Safety Gate (app/services/postprocessor.py)
         • Computes non-overlapping union-area lesion coverage (severity_pct)
         • Sorts predictions descending by calibrated confidence
         • Sets needs_expert_escalation = true if top confidence < 0.70
```

### API Endpoints (`app/onnx_main.py` — Zero-PyTorch ONNX Runtime)

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /` | Public | Service metadata, model version (`v4_onnx_fp32`), supported 8 crops & 32 classes. |
| `GET /health` | Public | Readiness check, runtime device, loaded YOLO & Classifier filenames. |
| `POST /validate` | `X-API-Key`* | Runs only the OpenCV quality gate (`blur_laplacian`, `mean_brightness`, `width`, `height`). |
| `POST /predict` *(alias `/validate-and-predict`)* | `X-API-Key`* | Full quality gate + Two-Stage inference. Accepts multipart **`file`** or **`image`**, optional **`crop_hint`**, and optional **`confidence_threshold`**. |

*\*`X-API-Key` header is enforced whenever the `CV_API_KEY` environment variable is set.*

### Deployment Targets

- **AWS Production (`eu-north-1`):** EC2 + Docker ([Dockerfile.aws](Dockerfile.aws)) + private S3 bucket (`v4_onnx/`) with IAM Instance Role (`boto3`), port **`8001`**, `~412 MB` RSS RAM, zero PyTorch at runtime.
  - Setup guide: [buildspec.yml](buildspec.yml) also supports AWS CodeBuild → ECR → App Runner in supported regions.
- **Public Model Registry (Backup):** https://huggingface.co/AbelaTT/agri-cv-models
  - `v4_onnx/`: `yolo_v4_best.onnx` (`103.67 MB`), `classifier_v4_best.onnx` (`111.46 MB`), `v4_model_meta.json` (`T=0.7815`)
  - `v2_onnx/` & `v2/`: previous 5-crop deployment (still powering Render backup: `https://agri-cv-api.onrender.com`)

```bash
# Example cross-service request (Member 4 Backend -> CV Service)
curl -X POST "${CV_SERVICE_URL}/predict" \
  -H "X-API-Key: ${CV_API_KEY}" \
  -F "image=@leaf.jpg" \
  -F "crop_hint=coffee"
```

---

## 2. Final Scope: 8 Crops, 32 Classes

| Crop | Classes (`crop_hint` value) |
| :--- | :--- |
| **Apple** (3) | `Apple_Cedar_Apple_Rust`, `Apple_Healthy`, `Apple_Scab` (`apple`) |
| **Common Bean** (4 — *Ethiopia priority*) | `Bean_Angular_Leaf_Spot`, `Bean_Anthracnose`, `Bean_Healthy`, `Bean_Rust` (`bean`) |
| **Arabica Coffee** (5 — *Ethiopia #1 export*) | `Coffee_Cercospora`, `Coffee_Healthy`, `Coffee_Leaf_Rust`, `Coffee_Miner`, `Coffee_Phoma` (`coffee`) |
| **Corn / Maize** (4) | `Corn_Blight`, `Corn_Common_Rust`, `Corn_Gray_Leaf_Spot`, `Corn_Healthy` (`maize` / `corn`) |
| **Pepper** (2) | `Pepper_Bacterial_Spot`, `Pepper_Healthy` (`pepper`) |
| **Potato** (3) | `Potato_Early_Blight`, `Potato_Healthy`, `Potato_Late_Blight` (`potato`) |
| **Tomato** (8) | `Tomato_Bacterial_Spot`, `Tomato_Early_Blight`, `Tomato_Healthy`, `Tomato_Late_Blight`, `Tomato_Leaf_Mold`, `Tomato_Mosaic_Virus`, `Tomato_Septoria_Leaf_Spot`, `Tomato_Yellow_Leaf_Curl_Virus` (`tomato`) |
| **Wheat** (3 — *Ethiopia cereal*) | `Wheat_Healthy`, `Wheat_Septoria`, `Wheat_Stripe_Rust` (`wheat`) |

---

## 3. Version Progression (`v1 → v2 → v3 → v4`)

| Metric | v1 (2 crops) | v2 (5 crops) | v3 (5 crops) | **v4 Final (8 crops / 32 cls)** |
| :--- | :---: | :---: | :---: | :---: |
| **Notebook** | [v1](notebooks/train_two_stage_colab_kaggle.ipynb) | [v2](notebooks/train_two_stage_v2_colab_kaggle.ipynb) | [v3](notebooks/train_two_stage_v3_kaggle.ipynb) | [v4 Part 1](notebooks/train_two_stage_v4_kaggle.ipynb) + [Part 2](notebooks/train_two_stage_v4_part2_kaggle.ipynb) |
| **Stage-1 YOLO** | `yolov8n` | `yolov8s` | `yolov8s` | **`yolov8m` (52.0 MB)** |
| **Class-Aware `mAP@50`** | `55.98%` | `56.80%` | `56.55%` | **`59.87%`** |
| **Class-Aware `mAP@50-95`** | `41.29%` | `43.29%` | `43.69%` | **`47.14%`** |
| **Class-Agnostic `mAP@50`** | — | — | — | **`87.50%`** |
| **Class-Agnostic `mAP@50-95`** | — | — | — | **`66.05%`** |
| **Target Leaf Box Recall @ IoU≥0.50** | — | `83.28%` | `81.31%` | **`89.18%`** *(All leaves: **`92.04%`**)* |
| **Mean / Median Box IoU** | — | — | — | **`0.874 / 0.900`** |
| **Stage-2 Combined Images** | ~10k | ~18k | `35,457` | **`58,745`** *(`50.6%` real-field!)* |
| **PlantDoc Macro F1 (0% YOLO)** | `67.82%`* | `60.38%` | `62.61%` | **`63.44%`** *(n=273)* |
| **PlantDoc Macro F1 (`crop_hint`)** | — | — | `69.32%` | **`69.89%`** *(Acc: **`71.06%`**)* |
| **Multi-Field Accuracy (unmasked)** | — | — | `91.12%` | **`95.63%`** *(n=4,183)* |
| **Multi-Field Macro F1 (unmasked)** | — | — | `78.72%` | **`88.02%`** |
| **Multi-Field Macro F1 (`crop_hint`)** | — | — | `82.16%` | **`90.01%`** *(Acc: **`96.46%`**)* |
| **Macro ROC-AUC (Multi-Field)** | — | — | — | **`0.9946`** |
| **ECE (Raw → Calibrated `T=0.7815`)** | — | — | — | **`0.0386 → 0.0222`** *(Brier: `0.0732`)* |
| **`0.70` Gate Acc / Esc (Multi-Field)** | — | — | — | **`96.90%` acc / `1.27%` escalated** |
| **`0.70` Gate Acc / Esc (PlantDoc)** | `78.04% / 14.4%`* | `77.33% / 50.8%` | `73.27% / 28.9%` | **`72.31%` acc / `11.36%` escalated** |

*\*v1 evaluation included 80 easy PlantVillage lab fallback images. v4 `plantdoc_test` contains `273` crops vs `305` in v2/v3 because boxes `<64×64px` are filtered on save.*

### v4 Head-to-Head Model Selection

| Stage | Candidate | Key Score | Size (.pt) | Decision |
| :--- | :--- | :--- | :---: | :---: |
| Stage 1 | `yolov8s` | Class-Agn. `mAP@50-95 = 0.6246`, Target Recall `0.8525` | 22.5 MB | Runner-up |
| Stage 1 | **`yolov8m`** | **Class-Agn. `mAP@50-95 = 0.6605`, Target Recall `0.8918`, mIoU `0.8736`** | 52.0 MB | **Winner** |
| Stage 2 | `efficientnet_b3_300` (8+5 ep) | PD Mask F1 `0.6834`, Multi Mask F1 `0.8903`, Acc `0.9400` | 43.5 MB | Runner-up |
| Stage 2 | **`convnext_tiny_288` (14+8 ep)** | **PD Mask F1 `0.6989`, Multi Mask F1 `0.9001`, Acc `0.9563`** | 111.4 MB | **Winner** |

---

## 4. v4 Dataset Provenance & Exact Split (`58,745` Stage-2 Images)

- **Train (Phase 1 — all sources):** `52,886` (`90.03%`) | **Phase 2 (field-only):** `26,777`
- **Calibration Holdout (leak-free `T` fit):** `1,676`
- **Final Multi-Field Test:** `4,183` *(includes `273` untouched PlantDoc `TEST` crops)*
- **MD5 duplicates removed:** `6` | **PlantVillage kept:** `100%` (uncapped, balanced per epoch via `WeightedRandomSampler(power=0.65)`)

| Source Tag | Institution / Dataset | Phase-1 Train | Share | Held-Out Test (`n`) | Crop-Masked Test F1 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `pv` | PlantVillage (Penn State / EPFL, CC0) | `26,109` | `49.37%` | — | — |
| `ke_coffee` | JMuBEN / JMuBEN2 Arabica Coffee (Kenya, CC BY 4.0) | `6,000` | `11.35%` | `1,050` | **`100.00%`** |
| `tz_pot` | Irish Potato Imagery (Tanzania, NM-AIST/TARI, CC BY 4.0) | `4,797` | `9.07%` | `839` | **`99.64%`** |
| `pd` | PlantDoc (IIT Delhi, CC BY 4.0) | `4,426` | `8.37%` | `273` | **`69.89%`** |
| `tz_bean` | Common Beans Imagery (Tanzania, NM-AIST/TARI, CC BY 4.0) | `3,598` | `6.80%` | `630` | **`100.00%`** |
| `zn_maize` | Zenodo Maize `12609449` (CC BY 4.0) | `2,380` | `4.50%` | `417` | **`100.00%`** |
| `yr19_wheat` | Yellow-Rust-19 (Turkey Min. of Ag., CC0-1.0) | `1,920` | `3.63%` | `336` | **`83.63%`** |
| `tom24` | TOM2024 Raw (WASCAL W. Africa, CC BY 4.0) | `1,575` | `2.98%` | `276` | **`97.20%`** |
| `ug_bean` | Makerere AI Lab `ibean` (Uganda, MIT) | `1,037` | `1.96%` | `180` | **`99.44%`** |
| `peru_pot` | Cajamarca Potato Late Blight (Peru, CC BY 4.0) | `387` | `0.73%` | `68` | **`100.00%`** |
| `eth_wheat` | Bread Wheat Stripe Rust (**Ethiopia**, CC BY 4.0) | `326` | `0.62%` | `56` | **`98.10%`** |
| `apple_fds` | AppleScabFDs (LatHort Latvia, CC BY-NC-ND 4.0) | `238` | `0.45%` | `42` | **`91.81%`** |
| `eth_pep` | Hawassa Univ. Hot Pepper (**Ethiopia**, CC BY 4.0) | `93` | `0.18%` | `16` | **`100.00%`** |

> **Honest Limitations:**
> - Random held-out splits from single-institution datasets (`ke_coffee`, `tz_bean`, `tz_pot`, `zn_maize`) share camera/lighting conditions, so scores naturally sit near `99–100%`.
> - Cross-domain web datasets (**PlantDoc**: `69.89%` crop-masked Macro F1; **Yellow-Rust-19**: `83.63%`) reflect harder real-world generalization, especially for visually similar Tomato/Potato blights and tiny sample counts (`Corn_Gray_Leaf_Spot` n=4).
> - Stage-1 YOLO only has bounding boxes for the 5 PlantDoc crops (+ `other_leaf`). For Bean, Coffee, and Wheat, the service cleanly falls back to whole-leaf classification when no box is proposed.

---

## 5. v4 Diagnostic Charts

| Dataset Distribution & Source Share | Stage-1 Class-Agnostic PR & mIoU |
| :---: | :---: |
| ![v4 Dataset Distribution](experiments/v4_baseline/v4_dataset_distribution.png) | ![v4 YOLO Class-Agnostic Eval](experiments/v4_baseline/v4_yolo_class_agnostic_eval.png) |

| v2 → v3 → v4 Progression (18 Shared PlantDoc Classes) | Head-to-Head: ConvNeXt-Tiny vs EfficientNet-B3 |
| :---: | :---: |
| ![v2 vs v3 vs v4 Comparison](experiments/v4_baseline/v4_v2_v3_v4_comparison.png) | ![v4 Backbone Comparison](experiments/v4_baseline/v4_backbone_comparison.png) |

| Per-Source Generalization (12 Test Sources) | Per-Class P/R/F1 Breakdown (All 32 Classes) |
| :---: | :---: |
| ![v4 Per-Source Performance](experiments/v4_baseline/v4_per_source_performance.png) | ![v4 Per-Class F1 Breakdown](experiments/v4_baseline/v4_per_class_f1_breakdown.png) |

| Multi-Field Confusion Matrix (32 Classes, Crop-Masked) | PlantDoc Confusion Matrix (18 Classes) |
| :---: | :---: |
| ![v4 Multi-Field Confusion Matrix](experiments/v4_baseline/v4_confusion_matrix_multifield.png) | ![v4 PlantDoc Confusion Matrix](experiments/v4_baseline/v4_confusion_matrix_plantdoc.png) |

| Calibration Reliability Diagram (`ECE 0.0386 → 0.0222`) | Risk–Coverage Curve (Accepted Acc vs Escalation Rate) |
| :---: | :---: |
| ![v4 Calibration Reliability](experiments/v4_baseline/v4_calibration_reliability.png) | ![v4 Risk Coverage Curve](experiments/v4_baseline/v4_risk_coverage_curve.png) |

| EfficientNet-B3 Training Curves | Late-Fusion Ablation (`0% → 25%` YOLO) |
| :---: | :---: |
| ![v4 Training Curves](experiments/v4_baseline/v4_training_curves.png) | ![v4 Fusion Ablation](experiments/v4_baseline/v4_fusion_ablation.png) |

---

## 6. Running Locally, Exporting ONNX & Testing

```bash
# 1. Run zero-PyTorch ONNX service locally (from services/cv-service)
uvicorn app.onnx_main:app --host 0.0.0.0 --port 8001 --reload

# 2. Run full PyTorch service locally (if torch/ultralytics/timm installed)
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

# 3. Export PyTorch checkpoints to FP32 ONNX with parity check
python scripts/export_onnx.py \
  --version v4 \
  --yolo weights/yolo_v4_best.pt \
  --clf weights/classifier_convnext_tiny_288.pt \
  --out-dir weights/onnx_v4 \
  --temperature 0.7815

# 4. Run unit & API tests
pytest

# 5. Build lean AWS/ONNX container
docker build -f Dockerfile.aws -t agri-cv-service:v4 .
```

All raw metrics JSONs and text classification reports are stored in:
- [experiments/v4_baseline/](experiments/v4_baseline/) (`v4_metrics_summary.json`, `v4_dataset_stats.json`, `v4_per_source_metrics.json`, `v4_stage1_best.json`, `v4_model_meta.json`, `v4_classification_report_multifield.txt`, `v4_classification_report_plantdoc.txt`)
- [experiments/v3_baseline/](experiments/v3_baseline/) (`v3_metrics_summary.json`, `v3_dataset_stats.json`, `v3_classification_report.txt`)
- [experiments/v2_baseline/](experiments/v2_baseline/) & [experiments/v1_baseline/](experiments/v1_baseline/)
