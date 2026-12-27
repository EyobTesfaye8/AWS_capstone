from __future__ import annotations

import json
import os
import tempfile
import threading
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
        if key == "$or" and isinstance(expected, list):
            if not any(_matches_where(metadata, clause) for clause in expected):
                return False
            continue
        actual = metadata.get(key)
        if expected is None:
            continue
        if isinstance(expected, dict):
            for op, val in expected.items():
                if op == "$ne":
                    if isinstance(val, str):
                        if str(actual or "").lower() == val.lower():
                            return False
                    elif actual == val:
                        return False
                elif op == "$in" and isinstance(val, list):
                    norm_vals = [v.lower() if isinstance(v, str) else v for v in val]
                    act_cmp = str(actual or "").lower() if any(isinstance(v, str) for v in val) else actual
                    if act_cmp not in norm_vals:
                        return False
            continue
        if isinstance(expected, str):
            if str(actual or "").lower() != expected.lower():
                return False
        elif actual != expected:
            return False
    return True


def _sanitize_metadata(meta: Dict[str, Any]) -> Dict[str, str | int | float | bool]:
    """Ensure metadata values are ChromaDB-safe scalar primitives and add normalized shadow keys."""
    clean: Dict[str, str | int | float | bool] = {}
    for k, v in meta.items():
        if v is None:
            continue
        if isinstance(v, (str, int, float, bool)):
            clean[k] = v
        elif isinstance(v, list):
            clean[k] = ",".join(str(x).strip().lower() for x in v if str(x).strip())
        else:
            clean[k] = str(v)

    # Consistent lowercase shadow keys so ChromaDB exact-match `where` behaves identically to local fallback
    if "crop" in clean and isinstance(clean["crop"], str):
        clean["crop"] = clean["crop"].strip().lower()
    if "disease" in clean and isinstance(clean["disease"], str):
        clean["disease_norm"] = clean["disease"].strip().lower()
    return clean


class _LocalPersistentCollection:
    """
    Thread-safe persistent JSON + cached NumPy cosine collection used ONLY when `chromadb`
    cannot be imported in the active runtime (e.g. Python 3.15 pre-wheel environment).
    Uses RLock + atomic temp-file replace on writes and a cached normalized matrix on reads.
    """

    def __init__(self, path: Path, name: str) -> None:
        self.name = name
        self.file_path = path / f"{name}.json"
        self._lock = threading.RLock()
        self.records: Dict[str, Dict[str, Any]] = {}
        self._cached_ids: List[str] = []
        self._cached_dim: Optional[int] = None
        self._cached_matrix: Optional[np.ndarray] = None
        self._load()

    def _invalidate_matrix(self) -> None:
        self._cached_ids = []
        self._cached_dim = None
        self._cached_matrix = None

    def _load(self) -> None:
        with self._lock:
            if not self.file_path.exists():
                return
            try:
                data = json.loads(self.file_path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    self.records = data
                    self._invalidate_matrix()
            except Exception as exc:
                logger.warning("Could not load local vector collection %s: %s", self.name, exc)

    def _save(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(self.records, ensure_ascii=False)
        fd, tmp_name = tempfile.mkstemp(dir=str(self.file_path.parent), prefix=f".{self.name}_", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(payload)
            os.replace(tmp_name, self.file_path)
        except Exception:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise

    def count(self) -> int:
        with self._lock:
            return len(self.records)

    def model_summary(self) -> Dict[str, int]:
        counts: Dict[str, int] = {}
        with self._lock:
            for rec in self.records.values():
                meta = rec.get("metadata", {})
                model_id = str(meta.get("embedding_model") or "unknown")
                counts[model_id] = counts.get(model_id, 0) + 1
        return counts

    def upsert(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        with self._lock:
            for item_id, emb, doc, meta in zip(ids, embeddings, documents, metadatas):
                safe = _sanitize_metadata(meta)
                safe["embedding_dim"] = len(emb)
                self.records[item_id] = {
                    "embedding": emb,
                    "document": doc,
                    "metadata": safe,
                }
            self._invalidate_matrix()
            self._save()

    def update_metadata(
        self,
        *,
        where: Optional[Dict[str, Any]] = None,
        ids: Optional[List[str]] = None,
        updates: Dict[str, Any],
        document_override: Optional[str] = None,
    ) -> int:
        with self._lock:
            updated = 0
            targets = ids if ids is not None else [k for k, v in self.records.items() if _matches_where(v.get("metadata", {}), where)]
            for item_id in targets:
                rec = self.records.get(item_id)
                if not rec:
                    continue
                merged = dict(rec.get("metadata", {}))
                merged.update(updates)
                rec["metadata"] = _sanitize_metadata(merged)
                if document_override is not None:
                    rec["document"] = document_override
                updated += 1
            if updated:
                self._save()
            return updated

    def delete(self, where: Optional[Dict[str, Any]] = None, ids: Optional[List[str]] = None) -> None:
        with self._lock:
            if ids:
                for item_id in ids:
                    self.records.pop(item_id, None)
            elif where:
                to_remove = [k for k, v in self.records.items() if _matches_where(v.get("metadata", {}), where)]
                for k in to_remove:
                    self.records.pop(k, None)
            self._invalidate_matrix()
            self._save()

    def _ensure_matrix(self, expected_dim: int) -> None:
        if self._cached_matrix is not None and self._cached_dim == expected_dim:
            return
        ids: List[str] = []
        rows: List[np.ndarray] = []
        for item_id, record in self.records.items():
            vec = np.asarray(record["embedding"], dtype=np.float32)
            if vec.shape[0] != expected_dim:
                continue
            v_norm = float(np.linalg.norm(vec))
            if v_norm == 0.0:
                continue
            ids.append(item_id)
            rows.append(vec / v_norm)
        self._cached_ids = ids
        self._cached_dim = expected_dim
        self._cached_matrix = np.stack(rows, axis=0) if rows else np.empty((0, expected_dim), dtype=np.float32)

    def query(
        self,
        query_embedding: List[float],
        n_results: int = 5,
        where: Optional[Dict[str, Any]] = None,
        expected_model: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        with self._lock:
            if not self.records:
                return []
            q = np.asarray(query_embedding, dtype=np.float32)
            q_norm = float(np.linalg.norm(q))
            if q_norm == 0.0:
                return []
            q = q / q_norm

            # Check model/dimension mismatch explicitly so stale vectors are never silently mixed
            norm_expected = expected_model.replace("\\", "/") if expected_model else None
            if norm_expected:
                models_present = {
                    str(v.get("metadata", {}).get("embedding_model") or "").replace("\\", "/")
                    for v in self.records.values()
                }
                non_empty = {m for m in models_present if m}
                if non_empty and norm_expected not in non_empty:
                    logger.warning(
                        "Vector collection '%s' model mismatch: stored=%s, query=%s. Re-index recommended.",
                        self.name,
                        sorted(non_empty),
                        expected_model,
                    )

            self._ensure_matrix(q.shape[0])
            if self._cached_matrix is None or self._cached_matrix.shape[0] == 0:
                return []

            sims = self._cached_matrix @ q
            hits: List[VectorSearchHit] = []
            for idx, item_id in enumerate(self._cached_ids):
                record = self.records[item_id]
                meta = record.get("metadata", {})
                stored_model = str(meta.get("embedding_model") or "").replace("\\", "/")
                if norm_expected and stored_model and stored_model != norm_expected:
                    continue
                if not _matches_where(meta, where):
                    continue
                score = float(sims[idx])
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
      - agricultural_text   (BGE-M3 / fallback text embeddings)
      - agricultural_images (CLIP / SigLIP / fallback visual embeddings)
    Uses persistent ChromaDB when installed, with a thread-safe local NumPy/JSON fallback otherwise.
    Stamps embedding_model + embedding_dim and normalized shadow metadata keys on every vector.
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
        safe_metas = [_sanitize_metadata({**m, "embedding_dim": len(e)}) for m, e in zip(metadatas, embeddings)]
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
        safe_metas = [_sanitize_metadata({**m, "embedding_dim": len(e)}) for m, e in zip(metadatas, embeddings)]
        self._image_col.upsert(ids=ids, embeddings=embeddings, documents=documents, metadatas=safe_metas)

    def update_document_metadata(self, document_id: str, updates: Dict[str, Any]) -> int:
        """Sync admin PATCH document metadata edits directly into both vector collections."""
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        if not clean_updates:
            return 0
        count = 0
        if not self._use_chroma:
            count += self._text_col.update_metadata(where={"document_id": document_id}, updates=clean_updates)
            img_updates = {k: v for k, v in clean_updates.items() if k in {"crop", "disease", "is_verified"}}
            if img_updates:
                count += self._image_col.update_metadata(where={"document_id": document_id}, updates=img_updates)
            return count

        # ChromaDB metadata sync
        for col, allowed in ((self._text_col, None), (self._image_col, {"crop", "disease", "is_verified"})):
            sub = clean_updates if allowed is None else {k: v for k, v in clean_updates.items() if k in allowed}
            if not sub:
                continue
            existing = col.get(where={"document_id": document_id}, include=["metadatas"])
            ex_ids = existing.get("ids") or []
            ex_metas = existing.get("metadatas") or []
            if ex_ids:
                merged = [_sanitize_metadata({**(m or {}), **sub}) for m in ex_metas]
                col.update(ids=ex_ids, metadatas=merged)
                count += len(ex_ids)
        return count

    def update_image_metadata(self, image_id: str, updates: Dict[str, Any], document_override: Optional[str] = None) -> int:
        """Sync admin image caption / verified disease label updates directly into both collections."""
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        if not clean_updates and document_override is None:
            return 0
        if not self._use_chroma:
            c1 = self._image_col.update_metadata(ids=[image_id], updates=clean_updates, document_override=document_override)
            cap_updates = {k: v for k, v in clean_updates.items() if k in {"crop", "disease"}}
            c2 = self._text_col.update_metadata(
                ids=[f"{image_id}_cap"],
                updates=cap_updates,
                document_override=document_override,
            )
            return c1 + c2

        count = 0
        existing = self._image_col.get(ids=[image_id], include=["metadatas"])
        if existing.get("ids"):
            m = _sanitize_metadata({**(existing["metadatas"][0] or {}), **clean_updates})
            kwargs: Dict[str, Any] = {"ids": [image_id], "metadatas": [m]}
            if document_override is not None:
                kwargs["documents"] = [document_override]
            self._image_col.update(**kwargs)
            count += 1
        cap_id = f"{image_id}_cap"
        cap_ex = self._text_col.get(ids=[cap_id], include=["metadatas"])
        if cap_ex.get("ids"):
            cap_updates = {k: v for k, v in clean_updates.items() if k in {"crop", "disease"}}
            m2 = _sanitize_metadata({**(cap_ex["metadatas"][0] or {}), **cap_updates})
            kwargs2: Dict[str, Any] = {"ids": [cap_id], "metadatas": [m2]}
            if document_override is not None:
                kwargs2["documents"] = [document_override]
            self._text_col.update(**kwargs2)
            count += 1
        return count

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
        exclude_references: bool = True,
        expected_model: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        filters: Dict[str, Any] = {
            "crop": crop.strip().lower() if crop and crop.lower() != "all" else None,
            "disease_norm": disease.strip().lower() if disease else None,
            "document_id": document_id,
            "modality": modality,
        }
        if exclude_references:
            filters["is_reference"] = {"$ne": True}
        where = self._build_chroma_where(filters)

        if not self._use_chroma:
            return self._text_col.query(
                query_embedding,
                n_results=top_k,
                where=where,
                expected_model=expected_model,
            )

        kwargs: Dict[str, Any] = {"query_embeddings": [query_embedding], "n_results": top_k}
        if where:
            kwargs["where"] = where
        try:
            raw = self._text_col.query(**kwargs)
        except Exception:
            # Retry without disease_norm for legacy ChromaDB vectors missing shadow key
            if "disease_norm" in filters:
                filters.pop("disease_norm")
                filters["disease"] = disease
                where = self._build_chroma_where(filters)
                if where:
                    kwargs["where"] = where
                else:
                    kwargs.pop("where", None)
                raw = self._text_col.query(**kwargs)
            else:
                raise
        return self._parse_chroma_results(raw)

    def search_images(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        expected_model: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        where = self._build_chroma_where(
            {
                "crop": crop.strip().lower() if crop and crop.lower() != "all" else None,
                "disease_norm": disease.strip().lower() if disease else None,
                "document_id": document_id,
            }
        )
        if not self._use_chroma:
            return self._image_col.query(
                query_embedding,
                n_results=top_k,
                where=where,
                expected_model=expected_model,
            )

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
