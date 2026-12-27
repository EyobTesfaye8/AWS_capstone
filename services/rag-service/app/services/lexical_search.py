from __future__ import annotations

import math
import threading
from collections import Counter
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.core.config import normalize_crop
from app.models.document import TextChunkRecord
from app.services.query_understanding import normalize_text_for_match, tokenize_for_search


@dataclass
class LexicalHit:
    chunk_id: str
    score: float
    document_id: str
    page_number: int
    modality: str


class BM25LexicalIndex:
    """
    Thread-safe BM25Okapi lexical retriever built directly from SQLite/PostgreSQL TextChunkRecord rows.
    Complements dense embeddings for exact scientific names (e.g. Exserohilum turcicum),
    abbreviations (TLB, MLND, GLS), local terms, and Ethiopic script queries.
    """

    def __init__(self, k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self._lock = threading.RLock()
        self._dirty = True
        self._doc_ids: List[str] = []
        self._doc_tokens: List[List[str]] = []
        self._doc_tf: List[Counter[str]] = []
        self._doc_lens: List[int] = []
        self._avgdl: float = 0.0
        self._idf: Dict[str, float] = {}
        self._meta: Dict[str, dict] = {}

    def invalidate(self) -> None:
        with self._lock:
            self._dirty = True

    def _rebuild(self, db: Session) -> None:
        rows = db.query(TextChunkRecord).all()
        doc_ids: List[str] = []
        doc_tokens: List[List[str]] = []
        doc_tf: List[Counter[str]] = []
        doc_lens: List[int] = []
        df: Counter[str] = Counter()
        meta: Dict[str, dict] = {}

        for row in rows:
            # Include section title + disease tags so heading matches boost exact BM25 relevance
            combined = " ".join(
                part
                for part in (
                    row.section_title or "",
                    " ".join(row.diseases or []) if isinstance(row.diseases, list) else "",
                    row.disease or "",
                    row.text or "",
                )
                if part
            )
            tokens = tokenize_for_search(combined, remove_stopwords=True, stem=True)
            doc_ids.append(row.id)
            doc_tokens.append(tokens)
            tf = Counter(tokens)
            doc_tf.append(tf)
            doc_lens.append(len(tokens))
            for tok in tf:
                df[tok] += 1
            meta[row.id] = {
                "document_id": row.document_id,
                "crop": normalize_crop(row.crop or ""),
                "disease": normalize_text_for_match(row.disease or ""),
                "diseases": [normalize_text_for_match(str(d)) for d in (row.diseases or [])],
                "modality": row.modality,
                "page_number": row.page_number,
                "is_reference": bool(getattr(row, "is_reference", False)),
            }

        n_docs = len(doc_ids)
        avgdl = (sum(doc_lens) / n_docs) if n_docs else 0.0
        idf: Dict[str, float] = {}
        for tok, freq in df.items():
            # Standard Robertson-Spärck Jones IDF with positive floor
            idf[tok] = math.log(((n_docs - freq + 0.5) / (freq + 0.5)) + 1.0)

        self._doc_ids = doc_ids
        self._doc_tokens = doc_tokens
        self._doc_tf = doc_tf
        self._doc_lens = doc_lens
        self._avgdl = avgdl
        self._idf = idf
        self._meta = meta
        self._dirty = False

    def search(
        self,
        db: Session,
        query: str,
        *,
        top_k: int = 20,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        modality: Optional[str] = None,
        exclude_references: bool = True,
    ) -> List[LexicalHit]:
        q_tokens = tokenize_for_search(query, remove_stopwords=True, stem=True)
        if not q_tokens:
            return []

        norm_crop = normalize_crop(crop) if crop and crop.lower() != "all" else None
        norm_disease = normalize_text_for_match(disease) if disease else None

        with self._lock:
            if self._dirty:
                self._rebuild(db)
            if not self._doc_ids or self._avgdl <= 0:
                return []

            q_counts = Counter(q_tokens)
            scored: List[Tuple[float, str, dict]] = []
            for idx, cid in enumerate(self._doc_ids):
                m = self._meta[cid]
                if exclude_references and m["is_reference"]:
                    continue
                if norm_crop and m["crop"] != norm_crop:
                    continue
                if norm_disease:
                    if m["disease"] != norm_disease and norm_disease not in m["diseases"]:
                        continue
                if document_id and m["document_id"] != document_id:
                    continue
                if modality and m["modality"] != modality:
                    continue

                tf_map = self._doc_tf[idx]
                dl = self._doc_lens[idx]
                score = 0.0
                for term, q_mult in q_counts.items():
                    tf = tf_map.get(term, 0)
                    if tf == 0:
                        continue
                    idf = self._idf.get(term, 0.0)
                    denom = tf + self.k1 * (1.0 - self.b + self.b * (dl / self._avgdl))
                    score += idf * ((tf * (self.k1 + 1.0)) / denom) * min(q_mult, 2)

                if score > 0.0:
                    scored.append((score, cid, m))

        scored.sort(key=lambda item: item[0], reverse=True)
        if not scored:
            return []

        # Normalize relative to theoretical/observed ceiling smoothly in [0, 1]
        max_raw = scored[0][0]
        hits: List[LexicalHit] = []
        for raw, cid, m in scored[:top_k]:
            # Soft saturation keeps weak partial matches low rather than inflating to 1.0
            norm_score = round(min(1.0, raw / max(max_raw, 8.0)), 4)
            hits.append(
                LexicalHit(
                    chunk_id=cid,
                    score=norm_score,
                    document_id=m["document_id"],
                    page_number=m["page_number"],
                    modality=m["modality"],
                )
            )
        return hits
