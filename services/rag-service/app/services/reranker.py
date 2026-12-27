from __future__ import annotations

import math
from typing import List, Optional, Sequence

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.rag_response import RetrievedChunk
from app.services.query_understanding import QueryAnalysis, normalize_text_for_match, tokenize_for_search

logger = get_logger(__name__)


class RerankerService:
    """
    Cross-encoder reranker targeting BAAI/bge-reranker-base (via sentence-transformers).
    When torch / sentence-transformers are unavailable, transparently falls back to a
    deterministic lexical-coverage + exact-phrase + heading-match heuristic reranker
    and clearly reports is_fallback=True.
    """

    def __init__(self, backend: Optional[str] = None, model_name: Optional[str] = None) -> None:
        settings = get_settings()
        self.requested_backend = (backend or settings.reranker_backend).lower()
        self.model_name = model_name or settings.reranker_model
        self._model = None
        self._active_backend = "disabled"
        self._is_fallback = True
        self._initialize()

    def _initialize(self) -> None:
        if self.requested_backend == "disabled":
            self._active_backend = "disabled"
            self._is_fallback = False
            return
        if self.requested_backend == "heuristic":
            self._active_backend = "heuristic-overlap-fallback"
            self._is_fallback = True
            return
        try:
            from sentence_transformers import CrossEncoder  # type: ignore[import-not-found]

            self._model = CrossEncoder(self.model_name)
            self._active_backend = "cross-encoder"
            self._is_fallback = False
            logger.info("Loaded real cross-encoder reranker: %s", self.model_name)
        except Exception as exc:
            logger.warning(
                "Cross-encoder reranker '%s' unavailable (%s). Using explicit heuristic overlap fallback.",
                self.model_name,
                exc,
            )
            self._model = None
            self._active_backend = "heuristic-overlap-fallback"
            self._is_fallback = True

    @property
    def active_backend(self) -> str:
        return self._active_backend

    @property
    def is_fallback(self) -> bool:
        return self._is_fallback

    @staticmethod
    def _sigmoid(x: float) -> float:
        try:
            return 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, x))))
        except OverflowError:
            return 0.0 if x < 0 else 1.0

    def _heuristic_score(self, chunk: RetrievedChunk, analysis: QueryAnalysis) -> float:
        q_terms = set(analysis.content_terms)
        if not q_terms:
            return chunk.score * 0.5

        body_norm = normalize_text_for_match(chunk.content)
        sec_norm = normalize_text_for_match(chunk.section)
        body_tokens = set(tokenize_for_search(body_norm, remove_stopwords=True, stem=True))
        sec_tokens = set(tokenize_for_search(sec_norm, remove_stopwords=True, stem=True))

        term_cov = len(q_terms & body_tokens) / max(1, len(q_terms))
        sec_cov = len(q_terms & sec_tokens) / max(1, len(q_terms))

        # Exact disease / scientific phrase match gives strong precision boost
        disease_bonus = 0.0
        for dis in analysis.detected_diseases:
            if dis in body_norm or dis in sec_norm:
                disease_bonus = 0.25
                break
        if disease_bonus == 0.0:
            for sci in analysis.scientific_names:
                if sci.lower() in body_norm:
                    disease_bonus = 0.25
                    break

        # Intent alignment bonus (e.g., query asks management -> reward "management"/"control" chunk)
        intent_bonus = 0.0
        if analysis.intent == "management" and any(k in body_norm for k in ("management", "control", "resistant", "rotation", "fungicide")):
            intent_bonus = 0.08
        elif analysis.intent == "symptoms" and any(k in body_norm for k in ("symptom", "lesion", "spot", "pustule", "yellowing", "necrosis", "chlorosis")):
            intent_bonus = 0.08
        elif analysis.intent == "prevention" and any(k in body_norm for k in ("prevent", "rotation", "sanitation", "spacing", "resistant")):
            intent_bonus = 0.08

        # Blend dense/base similarity gently with coverage & domain bonuses
        combined = 0.45 * term_cov + 0.15 * sec_cov + 0.20 * min(1.0, chunk.score) + disease_bonus + intent_bonus
        return round(max(0.0, min(1.0, combined)), 4)

    def rerank(
        self,
        query: str,
        chunks: Sequence[RetrievedChunk],
        *,
        analysis: Optional[QueryAnalysis] = None,
        top_k: int = 5,
    ) -> List[RetrievedChunk]:
        if not chunks:
            return []
        if self._active_backend == "disabled":
            return list(chunks[:top_k])

        if self._model is not None and not self._is_fallback:
            pairs = [(query, f"{c.section}\n{c.content}" if c.section else c.content) for c in chunks]
            raw_scores = self._model.predict(pairs)
            reranked: List[RetrievedChunk] = []
            for chunk, raw in zip(chunks, raw_scores):
                calibrated = round(self._sigmoid(float(raw)), 4)
                reranked.append(chunk.model_copy(update={"score": calibrated}))
            reranked.sort(key=lambda c: c.score, reverse=True)
            return reranked[:top_k]

        qa = analysis or QueryAnalysis(original_query=query, normalized_query=normalize_text_for_match(query), expanded_query=query, content_terms=tokenize_for_search(query))
        reranked = [
            chunk.model_copy(update={"score": self._heuristic_score(chunk, qa)})
            for chunk in chunks
        ]
        reranked.sort(key=lambda c: (c.score, c.rrf_score or 0.0), reverse=True)
        return reranked[:top_k]
