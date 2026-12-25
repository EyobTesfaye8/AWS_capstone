from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


@dataclass
class VectorSearchHit:
    id: str
    score: float
    document: str
    metadata: Dict[str, Any]


def _matches_where(metadata: Dict[str, Any], where: Optional[Dict[str, Any]]) -> bool:
    if not where:
        return True
    for key, expected in where.items():
        if key == "$and" and isinstance(expected, list):
            if not all(_matches_where(metadata, clause) for clause in expected):
                return False
            continue
        actual = metadata.get(key)
        if expected is None:
            continue
        if isinstance(expected, str):
            if str(actual or "").lower() != expected.lower():
                return False
        elif actual != expected:
            return False
    return True


def _sanitize_metadata(meta: Dict[str, Any]) -> Dict[str, str | int | float | bool]:
    """Ensure metadata values are ChromaDB-safe scalar primitives (no binary blobs or None)."""
    clean: Dict[str, str | int | float | bool] = {}
    for k, v in meta.items():
        if v is None:
            continue
        if isinstance(v, (str, int, float, bool)):
            clean[k] = v
        else:
            clean[k] = str(v)
    return clean


class _LocalPersistentCollection:
    """
    Lightweight persistent JSON + NumPy cosine collection used ONLY when the `chromadb`
    package cannot be imported in the active runtime (e.g., Python 3.15 pre-wheel environment).
    Matches the exact add / upsert / delete / query / count API of ChromaDB collections.
    """

    def __init__(self, path: Path, name: str) -> None:
        self.name = name
        self.file_path = path / f"{name}.json"
        self.records: Dict[str, Dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if not self.file_path.exists():
            return
        try:
            data = json.loads(self.file_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                self.records = data
        except Exception as exc:
            logger.warning("Could not load local vector collection %s: %s", self.name, exc)

    def _save(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        self.file_path.write_text(json.dumps(self.records, ensure_ascii=False), encoding="utf-8")

    def count(self) -> int:
        return len(self.records)

    def upsert(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        for item_id, emb, doc, meta in zip(ids, embeddings, documents, metadatas):
            self.records[item_id] = {
                "embedding": emb,
                "document": doc,
                "metadata": _sanitize_metadata(meta),
            }
        self._save()

    def delete(self, where: Optional[Dict[str, Any]] = None, ids: Optional[List[str]] = None) -> None:
        if ids:
            for item_id in ids:
                self.records.pop(item_id, None)
        elif where:
            to_remove = [k for k, v in self.records.items() if _matches_where(v.get("metadata", {}), where)]
            for k in to_remove:
                self.records.pop(k, None)
        self._save()

    def query(
        self,
        query_embedding: List[float],
        n_results: int = 5,
        where: Optional[Dict[str, Any]] = None,
    ) -> List[VectorSearchHit]:
        if not self.records:
            return []
        q = np.asarray(query_embedding, dtype=np.float32)
        q_norm = float(np.linalg.norm(q))
        if q_norm == 0:
            return []
        q = q / q_norm

        hits: List[VectorSearchHit] = []
        for item_id, record in self.records.items():
            meta = record.get("metadata", {})
            if not _matches_where(meta, where):
                continue
            vec = np.asarray(record["embedding"], dtype=np.float32)
            if vec.shape != q.shape:
                continue
            v_norm = float(np.linalg.norm(vec))
            if v_norm == 0:
                continue
            score = float(np.dot(q, vec / v_norm))
            hits.append(
                VectorSearchHit(
                    id=item_id,
                    score=round(max(0.0, min(1.0, score)), 4),
                    document=record.get("document", ""),
                    metadata=meta,
                )
            )
        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:n_results]


class VectorStoreService:
    """
    Manages two STRICTLY SEPARATE collections:
      - agricultural_text   (BGE-M3 text embeddings)
      - agricultural_images (CLIP / SigLIP visual embeddings)
    Uses persistent ChromaDB when installed, with an explicit local NumPy/JSON fallback otherwise.
    """

    def __init__(self, persist_dir: Path | None = None, backend: str | None = None) -> None:
        settings = get_settings()
        self.persist_dir = Path(persist_dir or settings.chroma_db_dir)
        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self.text_collection_name = settings.text_collection_name
        self.image_collection_name = settings.image_collection_name
        self.requested_backend = (backend or settings.vector_store_backend).lower()

        self._use_chroma = False
        self._chroma_client = None
        self._text_col = None
        self._image_col = None
        self._initialize()

    def _initialize(self) -> None:
        if self.requested_backend != "local_numpy":
            try:
                import chromadb  # type: ignore[import-not-found]

                self._chroma_client = chromadb.PersistentClient(path=str(self.persist_dir))
                self._text_col = self._chroma_client.get_or_create_collection(
                    name=self.text_collection_name,
                    metadata={"hnsw:space": "cosine"},
                )
                self._image_col = self._chroma_client.get_or_create_collection(
                    name=self.image_collection_name,
                    metadata={"hnsw:space": "cosine"},
                )
                self._use_chroma = True
                logger.info("Initialized persistent ChromaDB at %s", self.persist_dir)
                return
            except Exception as exc:
                logger.warning(
                    "ChromaDB unavailable (%s). Using explicit persistent local NumPy/JSON store at %s.",
                    exc,
                    self.persist_dir,
                )

        self._use_chroma = False
        self._text_col = _LocalPersistentCollection(self.persist_dir, self.text_collection_name)
        self._image_col = _LocalPersistentCollection(self.persist_dir, self.image_collection_name)

    @property
    def backend_name(self) -> str:
        return "chromadb" if self._use_chroma else "local-numpy-json-fallback"

    @property
    def is_fallback(self) -> bool:
        return not self._use_chroma

    def _build_chroma_where(self, filters: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        items = [{k: v} for k, v in filters.items() if v not in (None, "", "all")]
        if not items:
            return None
        if len(items) == 1:
            return items[0]
        return {"$and": items}

    def upsert_text_vectors(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        if not ids:
            return
        safe_metas = [_sanitize_metadata(m) for m in metadatas]
        self._text_col.upsert(ids=ids, embeddings=embeddings, documents=documents, metadatas=safe_metas)

    def upsert_image_vectors(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        if not ids:
            return
        safe_metas = [_sanitize_metadata(m) for m in metadatas]
        self._image_col.upsert(ids=ids, embeddings=embeddings, documents=documents, metadatas=safe_metas)

    def delete_document(self, document_id: str) -> None:
        self._text_col.delete(where={"document_id": document_id})
        self._image_col.delete(where={"document_id": document_id})

    def search_text(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        modality: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        where = self._build_chroma_where(
            {
                "crop": crop.lower() if crop and crop != "all" else None,
                "disease": disease,
                "document_id": document_id,
                "modality": modality,
            }
        )
        if not self._use_chroma:
            return self._text_col.query(query_embedding, n_results=top_k, where=where)

        kwargs: Dict[str, Any] = {"query_embeddings": [query_embedding], "n_results": top_k}
        if where:
            kwargs["where"] = where
        raw = self._text_col.query(**kwargs)
        return self._parse_chroma_results(raw)

    def search_images(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        where = self._build_chroma_where(
            {
                "crop": crop.lower() if crop and crop != "all" else None,
                "disease": disease,
                "document_id": document_id,
            }
        )
        if not self._use_chroma:
            return self._image_col.query(query_embedding, n_results=top_k, where=where)

        kwargs: Dict[str, Any] = {"query_embeddings": [query_embedding], "n_results": top_k}
        if where:
            kwargs["where"] = where
        raw = self._image_col.query(**kwargs)
        return self._parse_chroma_results(raw)

    def _parse_chroma_results(self, raw: Dict[str, Any]) -> List[VectorSearchHit]:
        ids = (raw.get("ids") or [[]])[0]
        docs = (raw.get("documents") or [[]])[0]
        metas = (raw.get("metadatas") or [[]])[0]
        dists = (raw.get("distances") or [[]])[0]
        hits: List[VectorSearchHit] = []
        for item_id, doc, meta, dist in zip(ids, docs, metas, dists):
            score = max(0.0, min(1.0, 1.0 - float(dist)))
            hits.append(VectorSearchHit(id=item_id, score=round(score, 4), document=doc or "", metadata=meta or {}))
        return hits

    def text_count(self) -> int:
        return int(self._text_col.count())

    def image_count(self) -> int:
        return int(self._image_col.count())
