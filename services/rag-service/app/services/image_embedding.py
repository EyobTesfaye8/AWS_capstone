from __future__ import annotations

from pathlib import Path
from typing import List, Optional

try:
    import pymupdf as fitz
except ImportError:
    import fitz
import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

FALLBACK_IMAGE_MODEL_ID = "local-histogram-v2-centered"


class ImageEmbeddingService:
    """
    Visual embedding pipeline targeting SigLIP or CLIP (strictly separate vector space from BGE-M3).
    Supports batched image encoding AND text-to-image query encoding when SigLIP/CLIP is loaded.
    When torch / transformers are unavailable, falls back to a mean-centered RGB+texture histogram
    descriptor (192-d) to avoid positive-orthant similarity collapse (0.85-0.97 across unrelated images),
    and explicitly sets is_fallback=True.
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
            import torch  # type: ignore[import-not-found]
            from transformers import AutoModel, AutoProcessor  # type: ignore[import-not-found]

            is_local_dir = Path(self.model_name).exists()
            try:
                self._processor = AutoProcessor.from_pretrained(self.model_name, local_files_only=True)
                self._model = AutoModel.from_pretrained(
                    self.model_name,
                    low_cpu_mem_usage=True,
                    dtype=torch.float32,
                    local_files_only=True,
                )
            except Exception:
                if is_local_dir:
                    raise
                self._processor = AutoProcessor.from_pretrained(self.model_name)
                self._model = AutoModel.from_pretrained(
                    self.model_name,
                    low_cpu_mem_usage=True,
                    dtype=torch.float32,
                )
            self._model.eval()
            # Determine actual projected embedding dimension directly from loaded model config/output
            cfg = self._model.config
            proj_dim = getattr(cfg, "projection_dim", None)
            if not proj_dim:
                vis_cfg = getattr(cfg, "vision_config", None)
                txt_cfg = getattr(cfg, "text_config", None)
                proj_dim = getattr(vis_cfg, "hidden_size", None) or getattr(txt_cfg, "hidden_size", None) or 768
            # Verify via a single minimal dummy tensor forward pass when possible
            try:
                inputs = self._processor(text=["plant leaf"], padding="max_length", truncation=True, return_tensors="pt")
                with torch.no_grad():
                    feat = self._extract_feature_tensor(self._model.get_text_features(**inputs))
                proj_dim = int(feat.shape[-1])
            except Exception as dim_exc:
                logger.debug("Could not probe live SigLIP text feature dim (%s); using config dim %s", dim_exc, proj_dim)
            self._dimensions = int(proj_dim)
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

    @staticmethod
    def _extract_feature_tensor(output):
        """Handle both raw torch.Tensor and transformers v5 BaseModelOutputWithPooling outputs."""
        if hasattr(output, "pooler_output") and output.pooler_output is not None:
            return output.pooler_output
        if hasattr(output, "last_hidden_state") and output.last_hidden_state is not None:
            return output.last_hidden_state[:, 0]
        return output

    @property
    def active_backend(self) -> str:
        return self._active_backend

    @property
    def is_fallback(self) -> bool:
        return self._is_fallback

    @property
    def supports_text_to_image(self) -> bool:
        return (not self._is_fallback) and self._model is not None and self._processor is not None

    @property
    def dimensions(self) -> int:
        return self._dimensions

    @property
    def model_identifier(self) -> str:
        return self.model_name.replace("\\", "/") if not self._is_fallback else FALLBACK_IMAGE_MODEL_ID

    @property
    def reported_model_name(self) -> str:
        return self.model_name if not self._is_fallback else f"{FALLBACK_IMAGE_MODEL_ID} (target: {self.model_name})"

    def _fallback_embed_array(self, arr: np.ndarray) -> List[float]:
        """Compute zero-centered L2-normalized RGB histogram (96) + luma (32) + 4x4 grid RGB (48) + edge (16)."""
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

        # Center each sub-descriptor around its mean so vectors span all orthants instead of clustering at 0.90+
        def _center(x: np.ndarray) -> np.ndarray:
            return x - float(x.mean())

        vec = np.concatenate(
            [
                _center(r_hist.astype(np.float32) / (r_hist.sum() + 1e-6)),
                _center(g_hist.astype(np.float32) / (g_hist.sum() + 1e-6)),
                _center(b_hist.astype(np.float32) / (b_hist.sum() + 1e-6)),
                _center(l_hist.astype(np.float32) / (l_hist.sum() + 1e-6)),
                _center(np.asarray(grid_feats, dtype=np.float32)),
                _center(np.asarray(edge_feats, dtype=np.float32)),
            ]
        )
        norm = float(np.linalg.norm(vec))
        if norm > 0:
            vec /= norm
        return vec.tolist()

    def _load_rgb_array(self, image_path: Path | str) -> np.ndarray:
        """Load an image into a consistent (128, 128, 3) float32 array using Pillow or PyMuPDF fallback."""
        try:
            from PIL import Image  # type: ignore[import-not-found]

            with Image.open(image_path) as img:
                rgb = img.convert("RGB").resize((128, 128))
                return np.asarray(rgb, dtype=np.float32) / 255.0
        except ImportError:
            pix = fitz.Pixmap(str(image_path))
            if pix.n - pix.alpha != 3 or pix.alpha:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3]
            # Nearest-neighbor resize to (128, 128) for deterministic parity without Pillow
            ys = np.linspace(0, max(0, pix.height - 1), 128).astype(int)
            xs = np.linspace(0, max(0, pix.width - 1), 128).astype(int)
            resized = arr[np.ix_(ys, xs)]
            return resized.astype(np.float32) / 255.0

    def embed_image_path(self, image_path: Path | str) -> List[float]:
        return self.embed_image_paths([image_path])[0]

    def embed_image_paths(self, paths: List[Path | str], batch_size: int = 1) -> List[List[float]]:
        if not paths:
            return []
        if self._model is not None and self._processor is not None and not self._is_fallback:
            import torch  # type: ignore[import-not-found]
            from PIL import Image  # type: ignore[import-not-found]

            results: List[List[float]] = []
            step = max(1, batch_size)
            for start in range(0, len(paths), step):
                batch_paths = paths[start : start + step]
                imgs = []
                for p in batch_paths:
                    with Image.open(p) as im:
                        imgs.append(im.convert("RGB").copy())
                inputs = self._processor(images=imgs, return_tensors="pt")
                with torch.no_grad():
                    features = self._extract_feature_tensor(self._model.get_image_features(**inputs))
                    features = features / features.norm(p=2, dim=-1, keepdim=True).clamp(min=1e-12)
                arr = features.float().cpu().numpy().astype(np.float32)
                results.extend(v.tolist() for v in arr)
            return results
        return [self._fallback_embed_array(self._load_rgb_array(p)) for p in paths]

    def embed_text_query(self, text: str) -> Optional[List[float]]:
        """Encode a text query into SigLIP/CLIP shared image-text space (returns None on fallback)."""
        if not self.supports_text_to_image or not text or not text.strip():
            return None
        try:
            import torch  # type: ignore[import-not-found]

            padding = "max_length" if self._active_backend == "siglip" else True
            inputs = self._processor(text=[text.strip()], padding=padding, truncation=True, return_tensors="pt")
            with torch.no_grad():
                features = self._extract_feature_tensor(self._model.get_text_features(**inputs))
                features = features / features.norm(p=2, dim=-1, keepdim=True).clamp(min=1e-12)
            return features[0].float().cpu().numpy().astype(np.float32).tolist()
        except Exception as exc:
            logger.debug("Text-to-image embedding skipped: %s", exc)
            return None
