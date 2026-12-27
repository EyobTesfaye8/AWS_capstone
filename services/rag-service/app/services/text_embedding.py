from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import List

import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger
from app.services.query_understanding import tokenize_for_search

logger = get_logger(__name__)

FALLBACK_MODEL_ID = "local-hash-v2-unicode-stopword"


class TextEmbeddingService:
    """
    Text embedding pipeline targeting BAAI/bge-m3 (1024-d).
    When torch / sentence-transformers are unavailable or disabled, uses a deterministic
    Unicode-aware, stopword-filtered, stemmed hashed n-gram fallback (384-d) so Amharic/Ethiopic
    queries never collapse to zero vectors and stopwords do not inflate scores.
    Explicitly sets is_fallback=True so callers never confuse fallback vectors with BAAI/bge-m3.
    """

    def __init__(self, backend: str | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self.requested_backend = (backend or settings.text_embedding_backend).lower()
        self.model_name = model_name or settings.text_embedding_model
        self._model = None
        self._tokenizer = None
        self._active_backend = "local-hash-fallback"
        self._dimensions = 384
        self._is_fallback = True
        self._initialize()

    def _initialize(self) -> None:
        if self.requested_backend == "local_fallback":
            return

        is_local_dir = Path(self.model_name).exists()

        # 1. Preferred: sentence-transformers (when installed with scipy/scikit-learn)
        if self.requested_backend != "transformers":
            try:
                from sentence_transformers import SentenceTransformer  # type: ignore[import-not-found]

                self._model = SentenceTransformer(self.model_name)
                test_dim = self._model.get_sentence_embedding_dimension()
                self._dimensions = int(test_dim or 1024)
                self._active_backend = "sentence-transformers"
                self._is_fallback = False
                logger.info("Loaded real text embedding model: %s (%d-d)", self.model_name, self._dimensions)
                return
            except Exception as st_exc:
                logger.warning(
                    "sentence-transformers unavailable for '%s' (%s). Trying direct transformers loader.",
                    self.model_name,
                    st_exc,
                )

        # 2. Direct PyTorch + transformers loader (works without scipy/scikit-learn, e.g. Python 3.15.2)
        try:
            import torch  # type: ignore[import-not-found]
            from transformers import AutoModel, AutoTokenizer  # type: ignore[import-not-found]

            load_kwargs = {"local_files_only": True} if is_local_dir else {}
            try:
                self._tokenizer = AutoTokenizer.from_pretrained(self.model_name, **load_kwargs)
                self._model = AutoModel.from_pretrained(
                    self.model_name,
                    low_cpu_mem_usage=True,
                    dtype=torch.float32,
                    **load_kwargs,
                )
            except Exception:
                if is_local_dir:
                    raise
                # Retry strictly offline for already-cached HF models when network/HF Hub is unavailable
                self._tokenizer = AutoTokenizer.from_pretrained(self.model_name, local_files_only=True)
                self._model = AutoModel.from_pretrained(
                    self.model_name,
                    low_cpu_mem_usage=True,
                    dtype=torch.float32,
                    local_files_only=True,
                )

            self._model.eval()
            hidden = getattr(self._model.config, "hidden_size", 1024)
            self._dimensions = int(hidden or 1024)
            self._active_backend = "transformers-direct"
            self._is_fallback = False
            logger.info(
                "Loaded real text embedding model via direct transformers: %s (%d-d)",
                self.model_name,
                self._dimensions,
            )
            return
        except Exception as exc:
            logger.warning(
                "Text embedding model '%s' unavailable (%s). Using explicit local hash fallback (%d-d).",
                self.model_name,
                exc,
                self._dimensions,
            )
            self._model = None
            self._tokenizer = None
            self._active_backend = "local-hash-fallback"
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
    def model_identifier(self) -> str:
        """Stable identifier stamped into vector metadata to prevent cross-model vector mixing."""
        return self.model_name.replace("\\", "/") if not self._is_fallback else FALLBACK_MODEL_ID

    @property
    def reported_model_name(self) -> str:
        return self.model_name if not self._is_fallback else f"{FALLBACK_MODEL_ID} (target: {self.model_name})"

    def _fallback_embed(self, text: str) -> List[float]:
        vec = np.zeros(self._dimensions, dtype=np.float32)
        # Preserve Ethiopic/Unicode tokens, remove stopwords, fold US/UK spelling, and stem lightly
        tokens = tokenize_for_search(text, remove_stopwords=True, stem=True)
        if not tokens:
            return vec.tolist()

        # Sublinear term-frequency damping keeps repeated words from dominating cosine similarity
        features = list(tokens) + [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
        counts: dict[str, int] = {}
        for feat in features:
            counts[feat] = counts.get(feat, 0) + 1

        for feat, cnt in counts.items():
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "little") % self._dimensions
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            tf_w = 1.0 + math.log(cnt)
            type_w = 1.35 if "_" in feat else 1.0
            vec[idx] += sign * tf_w * type_w

        norm = float(np.linalg.norm(vec))
        if norm > 0 and not math.isnan(norm):
            vec /= norm
        return vec.tolist()

    def embed_texts(self, texts: List[str], batch_size: int = 32) -> List[List[float]]:
        if not texts:
            return []
        if self._model is not None and not self._is_fallback:
            if self._active_backend == "transformers-direct" and self._tokenizer is not None:
                import torch  # type: ignore[import-not-found]

                results: List[List[float]] = []
                for start in range(0, len(texts), batch_size):
                    batch = texts[start : start + batch_size]
                    inputs = self._tokenizer(
                        batch,
                        padding=True,
                        truncation=True,
                        max_length=512,
                        return_tensors="pt",
                    )
                    with torch.no_grad():
                        outputs = self._model(**inputs)
                        # BGE-M3 uses CLS pooling (index 0) + L2 normalization
                        embs = outputs.last_hidden_state[:, 0]
                        embs = torch.nn.functional.normalize(embs, p=2, dim=1)
                    arr = embs.float().cpu().numpy().astype(np.float32)
                    results.extend(v.tolist() for v in arr)
                return results

            vectors = self._model.encode(
                texts,
                batch_size=batch_size,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            return [v.tolist() for v in np.asarray(vectors, dtype=np.float32)]
        return [self._fallback_embed(t) for t in texts]

    def embed_query(self, query: str) -> List[float]:
        return self.embed_texts([query])[0]
