from __future__ import annotations

from pathlib import Path
from typing import List

import fitz
import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


class ImageEmbeddingService:
    """
    Visual embedding pipeline targeting SigLIP or CLIP (strictly separate vector space from BGE-M3).
    When torch / transformers are unavailable, falls back to a deterministic normalized RGB+texture
    histogram descriptor (192-d) and explicitly sets is_fallback=True.
    """

    def __init__(self, backend: str | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self.requested_backend = (backend or settings.image_embedding_backend).lower()
        self.model_name = model_name or settings.image_embedding_model
        self._model = None
        self._processor = None
        self._active_backend = "local-visual-histogram-fallback"
        self._dimensions = 192
        self._is_fallback = True
        self._initialize()

    def _initialize(self) -> None:
        if self.requested_backend == "local_fallback":
            return
        try:
            import torch  # type: ignore[import-not-found]  # noqa: F401
            from transformers import AutoModel, AutoProcessor  # type: ignore[import-not-found]

            self._processor = AutoProcessor.from_pretrained(self.model_name)
            self._model = AutoModel.from_pretrained(self.model_name)
            self._model.eval()
            self._dimensions = int(getattr(self._model.config, "projection_dim", 768))
            self._active_backend = "siglip" if "siglip" in self.model_name.lower() else "clip"
            self._is_fallback = False
            logger.info("Loaded real image embedding model: %s (%d-d)", self.model_name, self._dimensions)
        except Exception as exc:
            logger.warning(
                "Image embedding model '%s' unavailable (%s). Using explicit local visual histogram fallback (%d-d).",
                self.model_name,
                exc,
                self._dimensions,
            )
            self._model = None
            self._processor = None
            self._active_backend = "local-visual-histogram-fallback"
            self._is_fallback = True

    @property
    def active_backend(self) -> str:
        return self._active_backend

    @property
    def is_fallback(self) -> bool:
        return self._is_fallback

    @property
    def dimensions(self) -> int:
        return self._dimensions

    @property
    def reported_model_name(self) -> str:
        return self.model_name if not self._is_fallback else f"local-histogram-fallback (target: {self.model_name})"

    def _fallback_embed_array(self, arr: np.ndarray) -> List[float]:
        """Compute L2-normalized RGB histogram (96) + luma (32) + 4x4 grid RGB means (48) + edge variance (16)."""
        r_hist, _ = np.histogram(arr[:, :, 0], bins=32, range=(0.0, 1.0))
        g_hist, _ = np.histogram(arr[:, :, 1], bins=32, range=(0.0, 1.0))
        b_hist, _ = np.histogram(arr[:, :, 2], bins=32, range=(0.0, 1.0))

        luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
        l_hist, _ = np.histogram(luma, bins=32, range=(0.0, 1.0))

        h, w = luma.shape
        gx = np.abs(np.diff(luma, axis=1, prepend=luma[:, :1]))
        gy = np.abs(np.diff(luma, axis=0, prepend=luma[:1, :]))
        grad = gx + gy

        grid_feats: List[float] = []
        edge_feats: List[float] = []
        r_step = max(1, h // 4)
        c_step = max(1, w // 4)
        for ri in range(4):
            for ci in range(4):
                r0, r1 = ri * r_step, h if ri == 3 else (ri + 1) * r_step
                c0, c1 = ci * c_step, w if ci == 3 else (ci + 1) * c_step
                patch = arr[r0:r1, c0:c1]
                grid_feats.extend(patch.mean(axis=(0, 1)).tolist())
                edge_feats.append(float(grad[r0:r1, c0:c1].mean()))

        vec = np.concatenate(
            [
                r_hist.astype(np.float32) / (r_hist.sum() + 1e-6),
                g_hist.astype(np.float32) / (g_hist.sum() + 1e-6),
                b_hist.astype(np.float32) / (b_hist.sum() + 1e-6),
                l_hist.astype(np.float32) / (l_hist.sum() + 1e-6),
                np.asarray(grid_feats, dtype=np.float32),
                np.asarray(edge_feats, dtype=np.float32),
            ]
        )
        norm = float(np.linalg.norm(vec))
        if norm > 0:
            vec /= norm
        return vec.tolist()

    def _load_rgb_array(self, image_path: Path | str) -> np.ndarray:
        """Load an image into a normalized (H, W, 3) float32 array using Pillow or PyMuPDF fallback."""
        try:
            from PIL import Image  # type: ignore[import-not-found]

            with Image.open(image_path) as img:
                rgb = img.convert("RGB").resize((128, 128))
                return np.asarray(rgb, dtype=np.float32) / 255.0
        except ImportError:
            pix = fitz.Pixmap(str(image_path))
            if pix.n - pix.alpha != 3:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            elif pix.alpha:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
            return arr.astype(np.float32) / 255.0

    def embed_image_path(self, image_path: Path | str) -> List[float]:
        if self._model is not None and self._processor is not None and not self._is_fallback:
            import torch  # type: ignore[import-not-found]
            from PIL import Image  # type: ignore[import-not-found]

            with Image.open(image_path) as img:
                rgb = img.convert("RGB")
                inputs = self._processor(images=rgb, return_tensors="pt")
            with torch.no_grad():
                features = self._model.get_image_features(**inputs)
                features = features / features.norm(p=2, dim=-1, keepdim=True)
            return features[0].cpu().numpy().astype(np.float32).tolist()
        return self._fallback_embed_array(self._load_rgb_array(image_path))

    def embed_image_paths(self, paths: List[Path | str]) -> List[List[float]]:
        return [self.embed_image_path(p) for p in paths]
