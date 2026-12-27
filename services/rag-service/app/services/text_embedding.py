from __future__ import annotations

import hashlib
import math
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
    def model_identifier(self) -> str:
        """Stable identifier stamped into vector metadata to prevent cross-model vector mixing."""
        return self.model_name if not self._is_fallback else FALLBACK_MODEL_ID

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
