from __future__ import annotations

import math
from pathlib import Path
from typing import List, Optional, Sequence

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.rag_response import RetrievedChunk
from app.services.query_understanding import (
    QueryAnalysis,
    detect_language,
    normalize_text_for_match,
    tokenize_for_search,
)

logger = get_logger(__name__)

# Known multilingual reranker families that can safely score cross-lingual (e.g. Amharic/Oromo -> English) pairs.
_MULTILINGUAL_MODEL_HINTS = (
    "bge-reranker-v2-m3",
    "mmarco",
    "mminilm",
    "multilingual",
    "xlm-r",
    "xlmr",
    "gte-multilingual-reranker",
    "jina-reranker-v2",
)
# Known English-only reranker families that severely penalize non-English queries against English documents.
_ENGLISH_ONLY_MODEL_HINTS = (
    "ms-marco",
    "msmarco",
    "bge-reranker-base",
    "en-",
)


def is_english_only_reranker_model(model_name: str) -> bool:
    """Return True if model_name is non-multilingual / English-only (must be bypassed for non-English queries)."""
    low = (model_name or "").lower()
    if any(hint in low for hint in _MULTILINGUAL_MODEL_HINTS):
        return False
    if any(hint in low for hint in _ENGLISH_ONLY_MODEL_HINTS):
        return True
    # Safe default: bypass unrecognized models on non-English queries until explicitly confirmed multilingual.
    return True


class RerankerService:
    """
    Language-aware cross-encoder reranker.
    Uses sentence-transformers CrossEncoder when available, or direct PyTorch + transformers
    AutoModelForSequenceClassification otherwise (Python 3.15.2 compatible without scipy).
    For English-only models (e.g. cross-encoder/ms-marco-MiniLM-L-6-v2), strictly bypasses
    reranking on non-English, mixed, or unknown-language queries ('am', 'om', 'mixed', 'unknown')
    to preserve BGE-M3 multilingual retrieval scores and original ranking.
    """

    def __init__(self, backend: Optional[str] = None, model_name: Optional[str] = None) -> None:
        settings = get_settings()
        self.requested_backend = (backend or settings.reranker_backend).lower()
        self.model_name = model_name or settings.reranker_model
        self._model = None
        self._tokenizer = None
        self._active_backend = "disabled"
        self._is_fallback = True
        self._is_english_only = is_english_only_reranker_model(self.model_name)
        self.last_decision: dict[str, str] = {"language": "unknown", "action": "init", "reason": "not_run"}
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

        # 1. Preferred: sentence-transformers CrossEncoder (when installed with scipy/scikit-learn)
        if self.requested_backend != "transformers":
            try:
                from sentence_transformers import CrossEncoder  # type: ignore[import-not-found]

                self._model = CrossEncoder(self.model_name)
                self._active_backend = "cross-encoder"
                self._is_fallback = False
                logger.info("Loaded real cross-encoder reranker: %s", self.model_name)
                return
            except Exception as st_exc:
                logger.warning(
                    "sentence-transformers CrossEncoder unavailable for '%s' (%s). Trying direct transformers loader.",
                    self.model_name,
                    st_exc,
                )

        # 2. Direct PyTorch + transformers loader (works without scipy/scikit-learn, e.g. Python 3.15.2)
        try:
            import torch  # type: ignore[import-not-found]  # noqa: F401
            from transformers import AutoModelForSequenceClassification, AutoTokenizer  # type: ignore[import-not-found]

            is_local = Path(self.model_name).exists()
            try:
                # Prefer local cache first for fast, zero-network startup
                self._tokenizer = AutoTokenizer.from_pretrained(self.model_name, local_files_only=True)
                self._model = AutoModelForSequenceClassification.from_pretrained(
                    self.model_name,
                    local_files_only=True,
                )
            except Exception:
                if is_local:
                    raise
                self._tokenizer = AutoTokenizer.from_pretrained(self.model_name)
                self._model = AutoModelForSequenceClassification.from_pretrained(self.model_name)

            self._model.eval()
            self._active_backend = "transformers-cross-encoder"
            self._is_fallback = False
            logger.info("Loaded real cross-encoder reranker via direct transformers: %s", self.model_name)
            return
        except Exception as exc:
            logger.warning(
                "Cross-encoder reranker '%s' unavailable (%s). Using explicit heuristic overlap fallback.",
                self.model_name,
                exc,
            )
            self._model = None
            self._tokenizer = None
            self._active_backend = "heuristic-overlap-fallback"
            self._is_fallback = True

    @property
    def active_backend(self) -> str:
        return self._active_backend

    @property
    def is_fallback(self) -> bool:
        return self._is_fallback

    @property
    def is_english_only(self) -> bool:
        return self._is_english_only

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
            self.last_decision = {"language": "unknown", "action": "noop", "reason": "no_candidates"}
            return []

        lang = (analysis.language if analysis and analysis.language else detect_language(query)).lower()

        if self._active_backend == "disabled":
            self.last_decision = {"language": lang, "action": "bypassed_disabled", "reason": "reranker_disabled"}
            return list(chunks[:top_k])

        if self._model is not None and not self._is_fallback:
            # Language-aware safety gate: never let an English-only CrossEncoder crush
            # Amharic, Oromo, mixed, or unknown-language BGE-M3 retrieval scores.
            if self._is_english_only and lang != "en":
                self.last_decision = {
                    "language": lang,
                    "action": "bypassed_english_only_reranker",
                    "reason": f"model '{self.model_name}' is English-only; preserving original scores/ranking",
                }
                logger.debug(
                    "Bypassing English-only reranker '%s' for language='%s' (preserving %d original hits).",
                    self.model_name,
                    lang,
                    len(chunks),
                )
                return list(chunks[:top_k])

            if self._active_backend == "transformers-cross-encoder" and self._tokenizer is not None:
                import torch  # type: ignore[import-not-found]

                queries = [query] * len(chunks)
                passages = [f"{c.section}\n{c.content}" if c.section else c.content for c in chunks]
                inputs = self._tokenizer(
                    queries,
                    passages,
                    padding=True,
                    truncation=True,
                    max_length=512,
                    return_tensors="pt",
                )
                with torch.no_grad():
                    logits = self._model(**inputs).logits.squeeze(-1)
                    if logits.ndim == 0:
                        raw_scores = [float(logits.item())]
                    else:
                        raw_scores = [float(v) for v in logits.cpu().tolist()]
            else:
                pairs = [(query, f"{c.section}\n{c.content}" if c.section else c.content) for c in chunks]
                raw_scores = self._model.predict(pairs)
            reranked: List[RetrievedChunk] = []
            for chunk, raw in zip(chunks, raw_scores):
                calibrated = round(self._sigmoid(float(raw)), 4)
                reranked.append(chunk.model_copy(update={"score": calibrated}))
            reranked.sort(key=lambda c: c.score, reverse=True)
            self.last_decision = {
                "language": lang,
                "action": "reranked_cross_encoder",
                "reason": f"applied '{self.model_name}'",
            }
            return reranked[:top_k]

        # Heuristic fallback is English-lexical too; preserve dense BGE-M3 ranking for non-English queries.
        if lang != "en":
            self.last_decision = {
                "language": lang,
                "action": "bypassed_heuristic_non_english",
                "reason": "heuristic overlap reranker is English-oriented; preserving original scores/ranking",
            }
            return list(chunks[:top_k])

        qa = analysis or QueryAnalysis(original_query=query, normalized_query=normalize_text_for_match(query), expanded_query=query, content_terms=tokenize_for_search(query))
        reranked = [
            chunk.model_copy(update={"score": self._heuristic_score(chunk, qa)})
            for chunk in chunks
        ]
        reranked.sort(key=lambda c: (c.score, c.rrf_score or 0.0), reverse=True)
        self.last_decision = {"language": lang, "action": "reranked_heuristic", "reason": "fallback_active"}
        return reranked[:top_k]
