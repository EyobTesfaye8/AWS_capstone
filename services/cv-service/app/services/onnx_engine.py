"""Zero-PyTorch ONNX Runtime Two-Stage Crop Disease Detector (optimized for 512 MB RAM)."""

import json
import logging
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import urllib.request
import cv2
import numpy as np
import onnxruntime as ort

from app.core.config import settings
from app.schemas.cv_response import CVPredictResponse, PredictionItem, QualityMetrics
from app.services.label_mapper import map_raw_label
from app.services.postprocessor import postprocess_predictions

logger = logging.getLogger("cv-service.onnx")

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

DEFAULT_HF_BASE = "https://huggingface.co/AbelaTT/agri-cv-models/resolve/main/v2_onnx"


def _ensure_file_s3(local_path: Path, bucket: str, key: str, region: str) -> Path:
    """Download model artifact from private Amazon S3 using IAM role credentials if missing locally."""
    if local_path.exists() and local_path.stat().st_size > 0:
        return local_path
    import boto3

    local_path.parent.mkdir(parents=True, exist_ok=True)
    logger.info("Downloading s3://%s/%s -> %s (region=%s)", bucket, key, local_path, region)
    s3 = boto3.client("s3", region_name=region)
    s3.download_file(bucket, key, str(local_path))
    return local_path


def _ensure_file(local_path: Path, remote_url: str) -> Path:
    """Download model artifact from Hugging Face Hub if missing locally."""
    if local_path.exists() and local_path.stat().st_size > 0:
        return local_path
    local_path.parent.mkdir(parents=True, exist_ok=True)
    logger.info("Downloading %s -> %s", remote_url, local_path)
    urllib.request.urlretrieve(remote_url, str(local_path))
    return local_path


def _letterbox(
    img_bgr: np.ndarray,
    new_size: int = 640,
    color: Tuple[int, int, int] = (114, 114, 114),
) -> Tuple[np.ndarray, float, float, float]:
    """Resize image preserving aspect ratio with symmetric padding (matches Ultralytics)."""
    h, w = img_bgr.shape[:2]
    scale = min(new_size / h, new_size / w)
    new_w = int(round(w * scale))
    new_h = int(round(h * scale))
    resized = cv2.resize(img_bgr, (new_w, new_h), interpolation=cv2.INTER_LINEAR)

    pad_w = (new_size - new_w) / 2.0
    pad_h = (new_size - new_h) / 2.0
    top, bottom = int(round(pad_h - 0.1)), int(round(pad_h + 0.1))
    left, right = int(round(pad_w - 0.1)), int(round(pad_w + 0.1))
    canvas = cv2.copyMakeBorder(resized, top, bottom, left, right, cv2.BORDER_CONSTANT, value=color)
    return canvas, scale, left, top


def _softmax(x: np.ndarray) -> np.ndarray:
    finite_max = np.max(x)
    shifted = x - finite_max
    exps = np.exp(shifted)
    denom = np.sum(exps)
    if denom <= 0 or not np.isfinite(denom):
        return np.zeros_like(x, dtype=np.float32)
    return (exps / denom).astype(np.float32)


def _expand_bbox(
    x1: int, y1: int, x2: int, y2: int, img_w: int, img_h: int, pad_ratio: float
) -> Tuple[int, int, int, int]:
    pw = int(round((x2 - x1) * pad_ratio))
    ph = int(round((y2 - y1) * pad_ratio))
    return (
        max(0, x1 - pw),
        max(0, y1 - ph),
        min(img_w, x2 + pw),
        min(img_h, y2 + ph),
    )


class OnnxTwoStageEngine:
    """Memory-lean ONNX Runtime inference engine (no PyTorch/Ultralytics required)."""

    def __init__(self, weights_dir: Optional[Path] = None, hf_base_url: str = DEFAULT_HF_BASE) -> None:
        base_dir = weights_dir or (settings.resolve_path("weights") / "onnx")
        meta_file = os.getenv("ONNX_META_FILE", "v2_model_meta.json")
        yolo_file = os.getenv("ONNX_YOLO_FILE", "yolo_v2_best.onnx")
        clf_file = os.getenv("ONNX_CLF_FILE", "classifier_v2_best.onnx")

        s3_bucket = os.getenv("S3_WEIGHTS_BUCKET", settings.s3_weights_bucket).strip()
        s3_prefix = os.getenv("S3_WEIGHTS_PREFIX", settings.s3_weights_prefix).strip().strip("/")
        aws_region = os.getenv("AWS_REGION", settings.aws_region).strip()

        def _fetch(filename: str) -> Path:
            dest = base_dir / filename
            if s3_bucket:
                key = f"{s3_prefix}/{filename}" if s3_prefix else filename
                return _ensure_file_s3(dest, s3_bucket, key, aws_region)
            return _ensure_file(dest, f"{hf_base_url.rstrip('/')}/{filename}")

        meta_path = _fetch(meta_file)
        self.meta = json.loads(meta_path.read_text(encoding="utf-8"))
        yolo_file = self.meta.get("yolo_file", yolo_file)
        clf_file = self.meta.get("classifier_file", clf_file)

        yolo_path = _fetch(yolo_file)
        clf_path = _fetch(clf_file)

        self.model_version = str(self.meta.get("version", "onnx_fp32"))
        self.temperature = max(0.1, float(self.meta.get("temperature_scaling_T", 1.0)))
        self.yolo_img_size = int(self.meta["yolo"]["img_size"])
        self.yolo_names: Dict[int, str] = {int(k): v for k, v in self.meta["yolo"]["names"].items()}

        self.clf_img_size = int(self.meta["classifier"]["img_size"])
        self.clf_classes: List[str] = list(self.meta["classifier"]["class_names"])
        self.roi_pad_ratio = float(self.meta.get("roi_context_pad", settings.roi_context_pad))

        # Restrict threads to prevent RAM spikes on 0.1–1 vCPU free containers
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        opts.inter_op_num_threads = 1
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        self.yolo_session = ort.InferenceSession(str(yolo_path), opts, providers=["CPUExecutionProvider"])
        self.yolo_input_name = self.yolo_session.get_inputs()[0].name
        self.yolo_weights_label = f"{yolo_path.name} (ONNX FP32)"

        self.clf_session = ort.InferenceSession(str(clf_path), opts, providers=["CPUExecutionProvider"])
        self.clf_input_name = self.clf_session.get_inputs()[0].name
        self.clf_weights_label = f"{clf_path.name} (ONNX FP32)"

        logger.info("ONNX engine loaded | yolo=%s | clf=%s", self.yolo_weights_label, self.clf_weights_label)

    def _run_yolo(self, image_bgr: np.ndarray, conf_thresh: float) -> List[Tuple[int, int, int, int, float, str]]:
        orig_h, orig_w = image_bgr.shape[:2]
        padded, scale, pad_left, pad_top = _letterbox(image_bgr, self.yolo_img_size)
        rgb = cv2.cvtColor(padded, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        blob = np.transpose(rgb, (2, 0, 1))[np.newaxis, ...]

        raw = self.yolo_session.run(None, {self.yolo_input_name: blob})[0]
        # YOLOv8 ONNX output shape: (1, 4 + num_classes, 8400) -> transpose to (8400, 4 + num_classes)
        preds = np.squeeze(raw, axis=0).T
        if preds.shape[0] == 0:
            return []

        boxes_xywh = preds[:, :4]
        class_scores = preds[:, 4:]
        cls_ids = np.argmax(class_scores, axis=1)
        confs = class_scores[np.arange(class_scores.shape[0]), cls_ids]

        keep = confs >= conf_thresh
        if not np.any(keep):
            return []

        boxes_xywh = boxes_xywh[keep]
        cls_ids = cls_ids[keep]
        confs = confs[keep]

        # Convert center (cx, cy, w, h) in letterbox space -> (x, y, w, h) for OpenCV NMSBoxes
        nms_boxes = []
        decoded_xyxy = []
        for (cx, cy, bw, bh) in boxes_xywh:
            x1 = (cx - bw / 2.0 - pad_left) / scale
            y1 = (cy - bh / 2.0 - pad_top) / scale
            x2 = (cx + bw / 2.0 - pad_left) / scale
            y2 = (cy + bh / 2.0 - pad_top) / scale
            x1_i = max(0, min(orig_w - 1, int(round(x1))))
            y1_i = max(0, min(orig_h - 1, int(round(y1))))
            x2_i = max(x1_i + 1, min(orig_w, int(round(x2))))
            y2_i = max(y1_i + 1, min(orig_h, int(round(y2))))
            nms_boxes.append([x1_i, y1_i, x2_i - x1_i, y2_i - y1_i])
            decoded_xyxy.append((x1_i, y1_i, x2_i, y2_i))

        indices = cv2.dnn.NMSBoxes(
            nms_boxes,
            confs.tolist(),
            score_threshold=float(conf_thresh),
            nms_threshold=float(settings.iou_threshold),
        )
        if len(indices) == 0:
            return []

        detections = []
        for idx in np.array(indices).flatten():
            x1, y1, x2, y2 = decoded_xyxy[int(idx)]
            if (x2 - x1) < settings.min_roi_size_px or (y2 - y1) < settings.min_roi_size_px:
                continue
            cid = int(cls_ids[int(idx)])
            detections.append((x1, y1, x2, y2, float(confs[int(idx)]), self.yolo_names.get(cid, f"class_{cid}")))
        return detections

    def _run_classifier_probs(self, roi_bgr: np.ndarray, crop_hint: Optional[str] = None) -> np.ndarray:
        roi_rgb = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2RGB)
        resized = cv2.resize(roi_rgb, (self.clf_img_size, self.clf_img_size), interpolation=cv2.INTER_LINEAR)
        arr = resized.astype(np.float32) / 255.0
        arr = (arr - IMAGENET_MEAN) / IMAGENET_STD
        blob = np.transpose(arr, (2, 0, 1))[np.newaxis, ...]

        logits = self.clf_session.run(None, {self.clf_input_name: blob})[0][0].astype(np.float32)
        logits = logits / self.temperature

        # Zero-retraining crop-hint logit masking
        if crop_hint:
            norm_hint = crop_hint.strip().lower()
            if norm_hint == "corn":
                norm_hint = "maize"
            elif norm_hint in ("bell pepper", "bell_pepper"):
                norm_hint = "pepper"

            allowed = [i for i, name in enumerate(self.clf_classes) if map_raw_label(name)[0] == norm_hint]
            if allowed:
                masked = np.full_like(logits, -np.inf)
                for i in allowed:
                    masked[i] = logits[i]
                logits = masked

        return _softmax(logits)

    def _fuse_with_yolo_vote(
        self,
        clf_probs: np.ndarray,
        yolo_label: str,
        yolo_conf: float,
        crop_hint: Optional[str] = None,
    ) -> Tuple[str, float]:
        w_yolo = max(0.0, min(0.5, float(settings.yolo_disease_weight)))
        fused = clf_probs.copy()
        if w_yolo > 0.0 and yolo_label.lower() != "other_leaf":
            target = map_raw_label(yolo_label, crop_hint=crop_hint)[:2]
            vote_idx = None
            for i, name in enumerate(self.clf_classes):
                if name == yolo_label or map_raw_label(name)[:2] == target:
                    vote_idx = i
                    break
            if vote_idx is not None:
                yolo_vec = np.zeros_like(fused)
                yolo_vec[vote_idx] = min(1.0, max(0.0, yolo_conf))
                fused = ((1.0 - w_yolo) * fused) + (w_yolo * yolo_vec)
        best_idx = int(np.argmax(fused))
        return self.clf_classes[best_idx], float(min(1.0, fused[best_idx]))

    def predict(
        self,
        image_bgr: np.ndarray,
        metrics: QualityMetrics,
        crop_hint: Optional[str] = None,
        conf_threshold: Optional[float] = None,
    ) -> CVPredictResponse:
        height, width = image_bgr.shape[:2]
        conf_thresh = settings.confidence_threshold if conf_threshold is None else conf_threshold

        detections = self._run_yolo(image_bgr, conf_thresh=conf_thresh)
        predictions: List[PredictionItem] = []
        detected_crop: Optional[str] = crop_hint.lower() if crop_hint else None

        # Prefer specific target-crop boxes; ignore generic 'other_leaf' only when target boxes exist
        target_dets = [d for d in detections if d[5].lower() != "other_leaf"]
        chosen_dets = target_dets if target_dets else detections

        for x1, y1, x2, y2, yolo_conf, yolo_label in chosen_dets:
            px1, py1, px2, py2 = _expand_bbox(x1, y1, x2, y2, width, height, self.roi_pad_ratio)
            roi = image_bgr[py1:py2, px1:px2]
            if roi.size == 0:
                continue
            clf_probs = self._run_classifier_probs(roi, crop_hint=crop_hint)
            clf_label, fused_conf = self._fuse_with_yolo_vote(
                clf_probs, yolo_label, yolo_conf, crop_hint=crop_hint
            )
            combined_conf = round(fused_conf, 4)
            crop, clean_label, category = map_raw_label(clf_label, crop_hint=crop_hint)
            if crop and not detected_crop:
                detected_crop = crop
            predictions.append(
                PredictionItem(
                    label=clean_label,
                    category=category,
                    confidence=combined_conf,
                    bbox=[x1, y1, x2, y2],
                )
            )

        # Fallback: whole-leaf classification if YOLO proposes no box
        if not predictions:
            clf_probs = self._run_classifier_probs(image_bgr, crop_hint=crop_hint)
            best_idx = int(np.argmax(clf_probs))
            clf_label = self.clf_classes[best_idx]
            clf_conf = float(clf_probs[best_idx])
            crop, clean_label, category = map_raw_label(clf_label, crop_hint=crop_hint)
            if crop and not detected_crop:
                detected_crop = crop
            predictions.append(
                PredictionItem(
                    label=clean_label,
                    category=category,
                    confidence=round(clf_conf, 4),
                    bbox=[0, 0, width, height],
                )
            )

        predictions, severity_pct, needs_escalation = postprocess_predictions(
            predictions, image_shape=(height, width)
        )

        return CVPredictResponse(
            quality_passed=True,
            quality_issue=None,
            crop=detected_crop,
            severity_pct=severity_pct,
            needs_expert_escalation=needs_escalation,
            model_mode="two_stage_onnx_fp32",
            metrics=metrics,
            predictions=predictions,
        )
