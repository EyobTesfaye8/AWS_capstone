from __future__ import annotations

import hashlib
import math
import re
from typing import List

import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

TOKEN_RE = re.compile(r"[a-z0-9]{2,}")


class TextEmbeddingService:
    """
    Text embedding pipeline targeting BAAI/bge-m3 (1024-d).
    When torch / sentence-transformers are unavailable or disabled, uses a deterministic
    hashed n-gram embedding fallback and explicitly marks is_fallback=True so callers
    never confuse fallback vectors with BAAI/bge-m3.
    """

    def __init__(self, backend: str | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self.requested_backend = (backend or settings.text_embedding_backend).lower()
        self.model_name = model_name or settings.text_embedding_model
        self._model = None
        self._active_backend = "local-hash-fallback"
        self._dimensions = 384
        self._is_fallback = True
        self._initialize()

    def _initialize(self) -> None:
        if self.requested_backend == "local_fallback":
            return
        try:
            from sentence_transformers import SentenceTransformer  # type: ignore[import-not-found]

            self._model = SentenceTransformer(self.model_name)
            test_dim = self._model.get_sentence_embedding_dimension()
            self._dimensions = int(test_dim or 1024)
            self._active_backend = "sentence-transformers"
            self._is_fallback = False
            logger.info("Loaded real text embedding model: %s (%d-d)", self.model_name, self._dimensions)
        except Exception as exc:
            logger.warning(
                "Text embedding model '%s' unavailable (%s). Using explicit local hash fallback (%d-d).",
                self.model_name,
                exc,
                self._dimensions,
            )
            self._model = None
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
    def reported_model_name(self) -> str:
        return self.model_name if not self._is_fallback else f"local-hash-fallback (target: {self.model_name})"

    def _fallback_embed(self, text: str) -> List[float]:
        vec = np.zeros(self._dimensions, dtype=np.float32)
        tokens = TOKEN_RE.findall(text.lower())
        if not tokens:
            return vec.tolist()

        # Unigrams + bigrams for better lexical matching on agricultural terms (e.g., "late blight")
        features = list(tokens) + [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)]
        for feat in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            idx = int.from_bytes(digest[:4], "little") % self._dimensions
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            weight = 1.4 if "_" in feat else 1.0
            vec[idx] += sign * weight

        norm = float(np.linalg.norm(vec))
        if norm > 0 and not math.isnan(norm):
            vec /= norm
        return vec.tolist()

    def embed_texts(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        if self._model is not None and not self._is_fallback:
            vectors = self._model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
            return [v.tolist() for v in np.asarray(vectors, dtype=np.float32)]
        return [self._fallback_embed(t) for t in texts]

    def embed_query(self, query: str) -> List[float]:
        return self.embed_texts([query])[0]
