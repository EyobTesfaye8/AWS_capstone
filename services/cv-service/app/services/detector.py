"""Two-Stage Crop Disease Detection & Classification Service."""

from typing import List, Optional, Tuple
import cv2
import numpy as np
import torch
from PIL import Image
from torchvision import transforms

from app.core.config import settings
from app.models_loader.weights_loader import LoadedModels
from app.schemas.cv_response import CVPredictResponse, PredictionItem, QualityMetrics
from app.services.label_mapper import map_raw_label
from app.services.postprocessor import postprocess_predictions

def _build_transform(img_size: int) -> transforms.Compose:
    return transforms.Compose(
        [
            transforms.Resize((img_size, img_size)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ]
    )


def expand_bbox_with_padding(
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    img_width: int,
    img_height: int,
    pad_ratio: float,
) -> Tuple[int, int, int, int]:
    """Expand bounding box by pad_ratio on all sides (clamped to image bounds) for Stage-2 ROI cropping."""
    bw = x2 - x1
    bh = y2 - y1
    pw = int(round(bw * pad_ratio))
    ph = int(round(bh * pad_ratio))
    return (
        max(0, x1 - pw),
        max(0, y1 - ph),
        min(img_width, x2 + pw),
        min(img_height, y2 + ph),
    )


class CropDiseaseDetector:
    """Runs Stage-1 YOLOv8 localization + Stage-2 EfficientNet crop disease classification."""

    def __init__(self, models: LoadedModels) -> None:
        self.models = models
        self.transform = _build_transform(models.classifier_img_size)

    def _classify_crop_roi_probs(
        self,
        roi_bgr: np.ndarray,
        crop_hint: Optional[str] = None,
    ) -> Optional[np.ndarray]:
        if self.models.classifier_model is None or roi_bgr.size == 0:
            return None
        roi_rgb = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(roi_rgb)
        tensor = self.transform(pil_img).unsqueeze(0).to(self.models.device)
        with torch.no_grad():
            logits = self.models.classifier_model(tensor)[0]

            # Zero-retraining crop-hint logit masking: restrict probabilities to the requested crop
            if crop_hint:
                norm_hint = crop_hint.strip().lower()
                if norm_hint == "corn":
                    norm_hint = "maize"
                elif norm_hint in ("bell pepper", "bell_pepper"):
                    norm_hint = "pepper"

                allowed_indices = [
                    idx
                    for idx, name in self.models.classifier_classes.items()
                    if map_raw_label(name)[0] == norm_hint
                ]
                if allowed_indices:
                    mask = torch.full_like(logits, float("-inf"))
                    for idx in allowed_indices:
                        if 0 <= idx < logits.shape[0]:
                            mask[idx] = logits[idx]
                    logits = mask

            return torch.softmax(logits, dim=0).cpu().numpy()

    def _fuse_with_yolo_vote(
        self,
        clf_probs: np.ndarray,
        yolo_raw_label: str,
        yolo_conf: float,
        crop_hint: Optional[str] = None,
    ) -> Tuple[str, float]:
        """Blend 90% Stage-2 classifier probabilities with 10% Stage-1 disease vote (ignores other_leaf)."""
        w_yolo = max(0.0, min(0.5, float(settings.yolo_disease_weight)))
        fused = clf_probs.copy()

        if w_yolo > 0.0 and yolo_raw_label.lower() != "other_leaf":
            vote_idx = None
            target_crop, target_clean, _ = map_raw_label(yolo_raw_label, crop_hint=crop_hint)
            for idx, name in self.models.classifier_classes.items():
                if name == yolo_raw_label or map_raw_label(name)[:2] == (target_crop, target_clean):
                    vote_idx = idx
                    break
            if vote_idx is not None and 0 <= vote_idx < fused.shape[0]:
                yolo_vec = np.zeros_like(fused)
                yolo_vec[vote_idx] = min(1.0, max(0.0, yolo_conf))
                fused = ((1.0 - w_yolo) * fused) + (w_yolo * yolo_vec)

        best_idx = int(np.argmax(fused))
        class_name = self.models.classifier_classes.get(best_idx, f"class_{best_idx}")
        return class_name, float(min(1.0, fused[best_idx]))

    def predict(
        self,
        image_bgr: np.ndarray,
        metrics: QualityMetrics,
        crop_hint: Optional[str] = None,
        conf_threshold: Optional[float] = None,
    ) -> CVPredictResponse:
        """Detect diseased regions, classify cropped ROIs, and compute severity %."""
        height, width = image_bgr.shape[:2]
        conf_thresh = settings.confidence_threshold if conf_threshold is None else conf_threshold

        predictions: List[PredictionItem] = []
        detected_crop: Optional[str] = crop_hint.lower() if crop_hint else None

        if self.models.yolo_model is not None:
            results = self.models.yolo_model.predict(
                source=image_bgr,
                conf=conf_thresh,
                iou=settings.iou_threshold,
                device=self.models.device,
                verbose=False,
            )
            boxes = results[0].boxes if results else None
            if boxes is not None:
                for box in boxes:
                    x1, y1, x2, y2 = [int(round(v)) for v in box.xyxy[0].tolist()]
                    x1, y1 = max(0, x1), max(0, y1)
                    x2, y2 = min(width, x2), min(height, y2)
                    if x2 <= x1 or y2 <= y1:
                        continue

                    # Skip tiny noisy detections below min_roi_size_px
                    if (x2 - x1) < settings.min_roi_size_px or (y2 - y1) < settings.min_roi_size_px:
                        continue

                    yolo_conf = float(box.conf[0].item())
                    yolo_raw_label = str(self.models.yolo_model.names[int(box.cls[0].item())])

                    # Stage-2 classification on +12% padded ROI when fine-tuned classifier is loaded
                    if self.models.classifier_is_finetuned:
                        px1, py1, px2, py2 = expand_bbox_with_padding(
                            x1, y1, x2, y2, width, height, settings.roi_context_pad
                        )
                        roi = image_bgr[py1:py2, px1:px2]
                        clf_probs = self._classify_crop_roi_probs(roi, crop_hint=crop_hint)
                        if clf_probs is not None:
                            raw_label, fused_conf = self._fuse_with_yolo_vote(
                                clf_probs, yolo_raw_label, yolo_conf, crop_hint=crop_hint
                            )
                            combined_conf = round(fused_conf, 4)
                        else:
                            raw_label, combined_conf = yolo_raw_label, round(yolo_conf, 4)
                    else:
                        raw_label, combined_conf = yolo_raw_label, round(yolo_conf, 4)

                    crop, clean_label, category = map_raw_label(raw_label, crop_hint=crop_hint)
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

        # Fallback: if no box was proposed by YOLO but a fine-tuned classifier is loaded, classify whole leaf
        if not predictions and self.models.classifier_is_finetuned:
            clf_probs = self._classify_crop_roi_probs(image_bgr, crop_hint=crop_hint)
            if clf_probs is not None:
                best_idx = int(np.argmax(clf_probs))
                raw_label = self.models.classifier_classes.get(best_idx, f"class_{best_idx}")
                clf_conf = float(clf_probs[best_idx])
                crop, clean_label, category = map_raw_label(raw_label, crop_hint=crop_hint)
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
            predictions,
            image_shape=(height, width),
        )

        if self.models.yolo_is_finetuned and self.models.classifier_is_finetuned:
            mode = "two_stage_finetuned"
        elif self.models.yolo_is_finetuned:
            mode = "yolo_finetuned"
        elif self.models.classifier_is_finetuned:
            mode = "classifier_finetuned"
        else:
            mode = "pretrained_fallback"

        return CVPredictResponse(
            quality_passed=True,
            quality_issue=None,
            crop=detected_crop,
            severity_pct=severity_pct,
            needs_expert_escalation=needs_escalation,
            model_mode=mode,
            metrics=metrics,
            predictions=predictions,
        )

