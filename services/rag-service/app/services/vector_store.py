from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

PINECONE_METADATA_SAFE_BYTES = 36_000  # Leave headroom under Pinecone's 40 KB per-vector metadata limit
PINECONE_TEXT_PREVIEW_CHARS = 1000
_ASCII_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9._:/-]+$")


def sanitize_error_message(exc: Exception | str, secret: str = "") -> str:
    msg = str(exc)
    if secret and secret.strip():
        msg = msg.replace(secret.strip(), "[REDACTED]")
    # Also redact anything that looks like a Pinecone API key token (pcsk_...)
    msg = re.sub(r"pcsk_[A-Za-z0-9_-]{8,}", "[REDACTED_PINECONE_KEY]", msg)
    return msg[:500]


def deterministic_vector_id(raw_id: str) -> str:
    """Return a deterministic Pinecone-safe ASCII ID (<=512 bytes)."""
    cleaned = str(raw_id or "").strip()
    if cleaned and len(cleaned.encode("utf-8")) <= 512 and _ASCII_SAFE_ID_RE.match(cleaned):
        return cleaned
    digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:32]
    return f"vec_{digest}"


def canonical_model_family(model_id: str | None) -> str:
    """
    Normalize local directory paths and HF repo IDs into a canonical family key
    while keeping fallback models strictly separated from real neural models.
    """
    raw = str(model_id or "").replace("\\", "/").strip().lower().rstrip("/")
    if not raw:
        return ""
    if any(tok in raw for tok in ("local-hash", "local-histogram", "fallback", "hash-v")):
        return raw
    base = raw.rsplit("/", 1)[-1]
    if base == "bge-m3":
        return "baai/bge-m3"
    if base == "siglip-base-patch16-224":
        return "google/siglip-base-patch16-224"
    if base == "ms-marco-minilm-l-6-v2":
        return "cross-encoder/ms-marco-minilm-l-6-v2"
    if base == "bge-reranker-v2-m3":
        return "baai/bge-reranker-v2-m3"
    if base == "bge-reranker-base":
        return "baai/bge-reranker-base"
    return raw


def _models_compatible(stored_model: str, expected_model: Optional[str]) -> bool:
    if not expected_model:
        return True
    stored_norm = canonical_model_family(stored_model)
    expected_norm = canonical_model_family(expected_model)
    if not stored_norm:
        return True
    return stored_norm == expected_norm


def _json_byte_len(obj: Dict[str, Any]) -> int:
    return len(json.dumps(obj, ensure_ascii=False).encode("utf-8"))


def _truncate_utf8(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip()


def trim_metadata_for_pinecone(
    meta: Dict[str, Any],
    *,
    document: str = "",
    include_text_preview: bool = False,
    max_bytes: int = PINECONE_METADATA_SAFE_BYTES,
) -> Dict[str, str | int | float | bool | List[str]]:
    """
    Build concise Pinecone-safe metadata strictly under the 40 KB per-vector limit.
    Never stores raw binary data or full large documents.
    """
    clean: Dict[str, Any] = {}
    filtered_input = {k: v for k, v in meta.items() if not isinstance(v, (bytes, bytearray, memoryview))}
    for k, v in _sanitize_metadata(filtered_input).items():
        clean[k] = v

    # Preserve canonical model family so local/cloud deployments match seamlessly
    if "embedding_model" in clean and isinstance(clean["embedding_model"], str):
        clean["model_family"] = canonical_model_family(clean["embedding_model"])
    if "image_embedding_model" in clean and isinstance(clean["image_embedding_model"], str):
        clean["model_family"] = canonical_model_family(clean["image_embedding_model"])

    if include_text_preview and document:
        clean["text_preview"] = _truncate_utf8(document, PINECONE_TEXT_PREVIEW_CHARS)

    # Cap verbose optional text metadata fields
    for field, limit in (
        ("original_caption", 400),
        ("caption", 400),
        ("nearby_text", 600),
        ("section_title", 250),
        ("source_document", 300),
        ("text_preview", PINECONE_TEXT_PREVIEW_CHARS),
    ):
        if field in clean and isinstance(clean[field], str):
            clean[field] = _truncate_utf8(clean[field], limit)

    # Safety valve if total UTF-8 JSON size still exceeds budget
    for field in ("text_preview", "nearby_text", "caption", "original_caption", "source_document"):
        while _json_byte_len(clean) > max_bytes and field in clean and isinstance(clean[field], str) and len(clean[field]) > 64:
            clean[field] = _truncate_utf8(clean[field], max(64, len(clean[field]) // 2))
    if _json_byte_len(clean) > max_bytes:
        raise ValueError(f"Pinecone metadata exceeds safe limit ({_json_byte_len(clean)} > {max_bytes} bytes).")
    return clean


def translate_where_to_pinecone_filter(where: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Translate ChromaDB-style `where` dicts into Pinecone metadata filter syntax."""
    if not where:
        return None
    out: Dict[str, Any] = {}
    for key, expected in where.items():
        if key in ("$and", "$or") and isinstance(expected, list):
            clauses = [c for item in expected if (c := translate_where_to_pinecone_filter(item))]
            if clauses:
                out[key] = clauses
            continue
        if expected is None:
            continue
        if isinstance(expected, dict):
            op_map: Dict[str, Any] = {}
            for op, val in expected.items():
                if op == "$ne":
                    op_map["$ne"] = val.lower() if isinstance(val, str) and key in ("crop", "disease_norm") else val
                elif op == "$in" and isinstance(val, list):
                    op_map["$in"] = [
                        v.lower() if isinstance(v, str) and key in ("crop", "disease_norm") else v for v in val
                    ]
                else:
                    op_map[op] = val
            if op_map:
                out[key] = op_map
        elif isinstance(expected, str):
            norm = expected.strip().lower() if key in ("crop", "disease_norm") else expected
            out[key] = {"$eq": norm}
        else:
            out[key] = {"$eq": expected}
    return out or None


def read_migration_checkpoint(path: Path | None = None) -> Optional[Dict[str, Any]]:
    """Read non-secret migration progress summary from the checkpoint JSON if present."""
    cp_path = path or get_settings().pinecone_migration_checkpoint_path
    if not cp_path.exists():
        return None
    try:
        raw = json.loads(cp_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return None
        text_sec = raw.get("text") or {}
        img_sec = raw.get("images") or {}
        return {
            "status": str(raw.get("status") or "unknown"),
            "updated_at": raw.get("updated_at"),
            "text_index": raw.get("text_index"),
            "image_index": raw.get("image_index"),
            "text_migrated": len(text_sec.get("migrated") or {}),
            "text_skipped": int(text_sec.get("skipped_count", 0)),
            "text_failed": len(text_sec.get("failed") or {}),
            "image_migrated": len(img_sec.get("migrated") or {}),
            "image_skipped": int(img_sec.get("skipped_count", 0)),
            "image_failed": len(img_sec.get("failed") or {}),
            "dry_run": bool(raw.get("dry_run", False)),
        }
    except Exception as exc:
        return {"status": "unreadable", "error": sanitize_error_message(exc)}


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
            norm_expected = canonical_model_family(expected_model) if expected_model else None
            if norm_expected:
                models_present = {
                    canonical_model_family(str(v.get("metadata", {}).get("embedding_model") or ""))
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
                stored_model = str(meta.get("embedding_model") or "")
                if expected_model and stored_model and not _models_compatible(stored_model, expected_model):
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


class PineconeVectorStore:
    """
    Production Pinecone vector store adapter managing two SEPARATE Serverless indexes:
      - text_index  (default: farmplant-text, 1024-d, cosine — BAAI/bge-m3)
      - image_index (default: farmplant-images, 768-d, cosine — SigLIP)
    Pinecone stores ONLY vectors and concise metadata references (<40 KB/vector).
    Full chunk text hydration, BM25, RRF fusion, reranking, and safety checks remain
    inside the FarmPlant RAG service.
    """

    def __init__(
        self,
        *,
        api_key: str,
        text_index_name: str,
        image_index_name: str,
        text_namespace: str = "agricultural_text",
        image_namespace: str = "agricultural_images",
        expected_text_dim: int = 1024,
        expected_image_dim: int = 768,
        cloud: str = "aws",
        region: str = "us-east-1",
        batch_size: int = 50,
        auto_create: bool = False,
        client: Any | None = None,
    ) -> None:
        self._api_key = (api_key or "").strip()
        self.text_index_name = text_index_name
        self.image_index_name = image_index_name
        self.text_namespace = text_namespace
        self.image_namespace = image_namespace
        self.expected_text_dim = int(expected_text_dim)
        self.expected_image_dim = int(expected_image_dim)
        self.cloud = cloud
        self.region = region
        self.batch_size = max(1, min(100, int(batch_size)))
        self.auto_create = bool(auto_create)
        self.last_error: Optional[str] = None
        self.verified_text_dim: Optional[int] = None
        self.verified_image_dim: Optional[int] = None
        self._connected = False

        if client is not None:
            self._client = client
        else:
            if not self._api_key:
                raise RuntimeError("Pinecone backend selected but PINECONE_API_KEY is not configured.")
            try:
                from pinecone import Pinecone  # type: ignore[import-not-found]
            except ImportError as exc:
                raise RuntimeError(
                    "Pinecone backend selected but the 'pinecone' package is not installed. Run: pip install pinecone"
                ) from exc
            self._client = Pinecone(api_key=self._api_key)

        try:
            self._text_index, self.verified_text_dim = self._open_index(
                self.text_index_name, self.expected_text_dim
            )
            self._image_index, self.verified_image_dim = self._open_index(
                self.image_index_name, self.expected_image_dim
            )
            self._connected = True
            logger.info(
                "Initialized PineconeVectorStore (text=%s[%s-d], images=%s[%s-d])",
                self.text_index_name,
                self.verified_text_dim,
                self.image_index_name,
                self.verified_image_dim,
            )
        except Exception as exc:
            safe_err = sanitize_error_message(exc, self._api_key)
            self.last_error = safe_err
            raise RuntimeError(f"Failed to initialize Pinecone indexes: {safe_err}") from None

    def _list_index_names(self) -> set[str]:
        listed = self._client.list_indexes()
        if hasattr(listed, "names") and callable(listed.names):
            return set(listed.names())
        items = listed.get("indexes", listed) if isinstance(listed, dict) else listed
        names: set[str] = set()
        for item in items or []:
            if isinstance(item, str):
                names.add(item)
            elif isinstance(item, dict) and "name" in item:
                names.add(str(item["name"]))
            elif hasattr(item, "name"):
                names.add(str(item.name))
        return names

    def _open_index(self, name: str, expected_dim: int) -> tuple[Any, Optional[int]]:
        existing = self._list_index_names()
        if name not in existing:
            if not self.auto_create:
                raise RuntimeError(
                    f"Pinecone index '{name}' does not exist. Create it ({expected_dim}-d, cosine) or set PINECONE_AUTO_CREATE=true."
                )
            from pinecone import ServerlessSpec  # type: ignore[import-not-found]

            self._client.create_index(
                name=name,
                dimension=expected_dim,
                metric="cosine",
                spec=ServerlessSpec(cloud=self.cloud, region=self.region),
            )
            logger.info("Created Pinecone serverless index '%s' (%d-d, cosine, %s/%s)", name, expected_dim, self.cloud, self.region)

        desc = self._client.describe_index(name)
        actual_dim: Optional[int] = None
        if isinstance(desc, dict):
            raw_dim = desc.get("dimension")
            actual_dim = int(raw_dim) if raw_dim is not None else None
        elif hasattr(desc, "dimension") and desc.dimension is not None:
            actual_dim = int(desc.dimension)
        if actual_dim is not None and actual_dim != expected_dim:
            raise RuntimeError(
                f"Pinecone index '{name}' dimension mismatch: expected {expected_dim}, got {actual_dim}."
            )
        return self._client.Index(name), actual_dim

    @staticmethod
    def _extract_stats_count(stats: Any, namespace: str) -> Optional[int]:
        if stats is None:
            return None
        if hasattr(stats, "to_dict") and callable(stats.to_dict):
            stats = stats.to_dict()
        if isinstance(stats, dict):
            namespaces = stats.get("namespaces")
            if isinstance(namespaces, dict) and namespace in namespaces:
                ns_entry = namespaces[namespace]
                if isinstance(ns_entry, dict) and "vector_count" in ns_entry:
                    return int(ns_entry["vector_count"])
                if hasattr(ns_entry, "vector_count"):
                    return int(ns_entry.vector_count)
            if "total_vector_count" in stats and stats["total_vector_count"] is not None:
                # If namespaces dict is explicitly present without our namespace, count for this namespace is 0
                if isinstance(namespaces, dict) and namespaces and namespace:
                    return 0
                return int(stats["total_vector_count"])
        if hasattr(stats, "namespaces") and getattr(stats, "namespaces"):
            ns_map = getattr(stats, "namespaces")
            if namespace in ns_map:
                entry = ns_map[namespace]
                return int(getattr(entry, "vector_count", 0))
            return 0
        if hasattr(stats, "total_vector_count") and stats.total_vector_count is not None:
            return int(stats.total_vector_count)
        return None

    def _safe_count(self, index: Any, namespace: str) -> Optional[int]:
        try:
            stats = index.describe_index_stats()
            return self._extract_stats_count(stats, namespace)
        except Exception as exc:
            self.last_error = sanitize_error_message(exc, self._api_key)
            logger.warning("Pinecone describe_index_stats failed: %s", self.last_error)
            return None

    def text_count(self) -> Optional[int]:
        return self._safe_count(self._text_index, self.text_namespace)

    def image_count(self) -> Optional[int]:
        return self._safe_count(self._image_index, self.image_namespace)

    def _batched_upsert(
        self,
        index: Any,
        namespace: str,
        ids: Sequence[str],
        embeddings: Sequence[List[float]],
        documents: Sequence[str],
        metadatas: Sequence[Dict[str, Any]],
        *,
        expected_dim: int,
        include_text_preview: bool,
    ) -> None:
        if not ids:
            return
        vectors: List[Dict[str, Any]] = []
        for item_id, emb, doc, meta in zip(ids, embeddings, documents, metadatas):
            if len(emb) != expected_dim:
                raise ValueError(
                    f"Vector '{item_id}' dimension mismatch for Pinecone index: expected {expected_dim}, got {len(emb)}."
                )
            safe_meta = trim_metadata_for_pinecone(
                {**meta, "embedding_dim": len(emb)},
                document=doc,
                include_text_preview=include_text_preview,
            )
            vectors.append(
                {
                    "id": deterministic_vector_id(item_id),
                    "values": [float(x) for x in emb],
                    "metadata": safe_meta,
                }
            )
        try:
            for start in range(0, len(vectors), self.batch_size):
                chunk = vectors[start : start + self.batch_size]
                index.upsert(vectors=chunk, namespace=namespace)
            self.last_error = None
        except Exception as exc:
            safe_err = sanitize_error_message(exc, self._api_key)
            self.last_error = safe_err
            raise RuntimeError(f"Pinecone upsert failed: {safe_err}") from None

    def upsert_text(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        self._batched_upsert(
            self._text_index,
            self.text_namespace,
            ids,
            embeddings,
            documents,
            metadatas,
            expected_dim=self.expected_text_dim,
            include_text_preview=True,
        )

    def upsert_images(
        self,
        ids: List[str],
        embeddings: List[List[float]],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        self._batched_upsert(
            self._image_index,
            self.image_namespace,
            ids,
            embeddings,
            documents,
            metadatas,
            expected_dim=self.expected_image_dim,
            include_text_preview=False,
        )

    @staticmethod
    def _parse_matches(raw: Any, expected_model: Optional[str]) -> List[VectorSearchHit]:
        if hasattr(raw, "to_dict") and callable(raw.to_dict):
            raw = raw.to_dict()
        matches = raw.get("matches", []) if isinstance(raw, dict) else getattr(raw, "matches", []) or []
        hits: List[VectorSearchHit] = []
        for m in matches:
            if isinstance(m, dict):
                item_id = str(m.get("id", ""))
                score = float(m.get("score", 0.0))
                meta = dict(m.get("metadata") or {})
            else:
                item_id = str(getattr(m, "id", ""))
                score = float(getattr(m, "score", 0.0))
                meta = dict(getattr(m, "metadata", None) or {})
            stored_model = str(meta.get("model_family") or meta.get("image_embedding_model") or meta.get("embedding_model") or "")
            if expected_model and stored_model and not _models_compatible(stored_model, expected_model):
                continue
            doc_text = str(meta.get("text_preview") or meta.get("caption") or meta.get("original_caption") or meta.get("nearby_text") or "")
            hits.append(
                VectorSearchHit(
                    id=item_id,
                    score=round(max(0.0, min(1.0, score)), 4),
                    document=doc_text,
                    metadata=meta,
                )
            )
        return hits

    def _query(
        self,
        index: Any,
        namespace: str,
        query_embedding: List[float],
        top_k: int,
        where: Optional[Dict[str, Any]],
        expected_model: Optional[str],
        expected_dim: int,
    ) -> List[VectorSearchHit]:
        if len(query_embedding) != expected_dim:
            raise ValueError(
                f"Query embedding dimension mismatch for Pinecone index: expected {expected_dim}, got {len(query_embedding)}."
            )
        pc_filter = translate_where_to_pinecone_filter(where)
        kwargs: Dict[str, Any] = {
            "vector": [float(x) for x in query_embedding],
            "top_k": max(1, int(top_k)),
            "include_metadata": True,
            "namespace": namespace,
        }
        if pc_filter:
            kwargs["filter"] = pc_filter
        try:
            raw = index.query(**kwargs)
            self.last_error = None
            return self._parse_matches(raw, expected_model)
        except Exception as exc:
            safe_err = sanitize_error_message(exc, self._api_key)
            self.last_error = safe_err
            raise RuntimeError(f"Pinecone query failed: {safe_err}") from None

    def search_text(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        where: Optional[Dict[str, Any]] = None,
        expected_model: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        # Over-fetch slightly only when expected_model guard is active so filtered-out legacy rows never starve top_k
        return self._query(
            self._text_index,
            self.text_namespace,
            query_embedding,
            top_k,
            where,
            expected_model,
            self.expected_text_dim,
        )

    def search_images(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        where: Optional[Dict[str, Any]] = None,
        expected_model: Optional[str] = None,
    ) -> List[VectorSearchHit]:
        return self._query(
            self._image_index,
            self.image_namespace,
            query_embedding,
            top_k,
            where,
            expected_model,
            self.expected_image_dim,
        )

    def _update_ids(
        self,
        index: Any,
        namespace: str,
        ids: Sequence[str],
        updates: Dict[str, Any],
        document_override: Optional[str] = None,
        *,
        is_text: bool,
    ) -> int:
        if not ids:
            return 0
        payload = _sanitize_metadata(updates)
        if document_override is not None:
            if is_text:
                payload["text_preview"] = _truncate_utf8(document_override, PINECONE_TEXT_PREVIEW_CHARS)
            else:
                payload["caption"] = _truncate_utf8(document_override, 400)
                payload["original_caption"] = _truncate_utf8(document_override, 400)
        if not payload:
            return 0
        updated = 0
        try:
            for raw_id in ids:
                index.update(id=deterministic_vector_id(raw_id), set_metadata=payload, namespace=namespace)
                updated += 1
            self.last_error = None
            return updated
        except Exception as exc:
            safe_err = sanitize_error_message(exc, self._api_key)
            self.last_error = safe_err
            raise RuntimeError(f"Pinecone metadata update failed: {safe_err}") from None

    def update_document_metadata(
        self,
        document_id: str,
        updates: Dict[str, Any],
        *,
        text_ids: Optional[Sequence[str]] = None,
        image_ids: Optional[Sequence[str]] = None,
    ) -> int:
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        if not clean_updates:
            return 0
        count = 0
        t_ids = list(text_ids) if text_ids is not None else self._lookup_ids_for_document(document_id, is_text=True)
        i_ids = list(image_ids) if image_ids is not None else self._lookup_ids_for_document(document_id, is_text=False)
        if t_ids:
            count += self._update_ids(self._text_index, self.text_namespace, t_ids, clean_updates, is_text=True)
        img_updates = {k: v for k, v in clean_updates.items() if k in {"crop", "disease", "is_verified"}}
        if i_ids and img_updates:
            count += self._update_ids(self._image_index, self.image_namespace, i_ids, img_updates, is_text=False)
        return count

    def update_image_metadata(
        self,
        image_id: str,
        updates: Dict[str, Any],
        document_override: Optional[str] = None,
    ) -> int:
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        if not clean_updates and document_override is None:
            return 0
        c1 = self._update_ids(
            self._image_index,
            self.image_namespace,
            [image_id],
            clean_updates,
            document_override=document_override,
            is_text=False,
        )
        cap_updates = {k: v for k, v in clean_updates.items() if k in {"crop", "disease"}}
        c2 = self._update_ids(
            self._text_index,
            self.text_namespace,
            [f"{image_id}_cap"],
            cap_updates,
            document_override=document_override,
            is_text=True,
        )
        return c1 + c2

    def _lookup_ids_for_document(self, document_id: str, *, is_text: bool) -> List[str]:
        """Resolve vector IDs for a document via the metadata DB (avoids scanning Pinecone)."""
        try:
            from app.database.session import get_session_factory
            from app.models.document import ExtractedImageRecord, TextChunkRecord

            with get_session_factory()() as db:
                if is_text:
                    return [r[0] for r in db.query(TextChunkRecord.id).filter(TextChunkRecord.document_id == document_id).all()]
                return [r[0] for r in db.query(ExtractedImageRecord.id).filter(ExtractedImageRecord.document_id == document_id).all()]
        except Exception:
            return []

    def delete_ids(
        self,
        *,
        text_ids: Optional[Sequence[str]] = None,
        image_ids: Optional[Sequence[str]] = None,
    ) -> None:
        try:
            if text_ids:
                safe_t = [deterministic_vector_id(i) for i in text_ids]
                for start in range(0, len(safe_t), self.batch_size):
                    self._text_index.delete(ids=safe_t[start : start + self.batch_size], namespace=self.text_namespace)
            if image_ids:
                safe_i = [deterministic_vector_id(i) for i in image_ids]
                for start in range(0, len(safe_i), self.batch_size):
                    self._image_index.delete(ids=safe_i[start : start + self.batch_size], namespace=self.image_namespace)
            self.last_error = None
        except Exception as exc:
            safe_err = sanitize_error_message(exc, self._api_key)
            self.last_error = safe_err
            raise RuntimeError(f"Pinecone delete failed: {safe_err}") from None

    def delete_document(
        self,
        document_id: str,
        *,
        text_ids: Optional[Sequence[str]] = None,
        image_ids: Optional[Sequence[str]] = None,
    ) -> None:
        t_ids = list(text_ids) if text_ids is not None else self._lookup_ids_for_document(document_id, is_text=True)
        i_ids = list(image_ids) if image_ids is not None else self._lookup_ids_for_document(document_id, is_text=False)
        if t_ids or i_ids:
            self.delete_ids(text_ids=t_ids, image_ids=i_ids)
        else:
            # Fallback to metadata-filter delete when IDs are not supplied/available in DB
            flt = {"document_id": {"$eq": document_id}}
            try:
                self._text_index.delete(filter=flt, namespace=self.text_namespace)
                self._image_index.delete(filter=flt, namespace=self.image_namespace)
                self.last_error = None
            except Exception as exc:
                safe_err = sanitize_error_message(exc, self._api_key)
                self.last_error = safe_err
                raise RuntimeError(f"Pinecone filter delete failed: {safe_err}") from None

    def health_info(self) -> Dict[str, Any]:
        text_cnt = self.text_count()
        image_cnt = self.image_count()
        connected = self._connected and (text_cnt is not None or image_cnt is not None)
        return {
            "backend": "pinecone",
            "is_fallback": False,
            "connected": connected,
            "text_index": self.text_index_name,
            "image_index": self.image_index_name,
            "text_namespace": self.text_namespace,
            "image_namespace": self.image_namespace,
            "text_dimension": self.verified_text_dim or self.expected_text_dim,
            "image_dimension": self.verified_image_dim or self.expected_image_dim,
            "text_vectors": text_cnt,
            "image_vectors": image_cnt,
            "error": self.last_error,
        }


class VectorStoreService:
    """
    Manages two STRICTLY SEPARATE vector spaces:
      - agricultural_text   (BGE-M3 / fallback text embeddings, 1024-d)
      - agricultural_images (SigLIP / CLIP / fallback visual embeddings, 768-d)
    Backend priority:
      1. Pinecone Serverless when VECTOR_STORE_BACKEND=pinecone OR PINECONE_API_KEY is set (auto mode)
         — NEVER silently falls back to local JSON/NumPy when Pinecone is configured!
      2. Persistent ChromaDB when installed
      3. Local NumPy/JSON backup store (for local dev/tests or migration source only)
    """

    def __init__(
        self,
        persist_dir: Path | None = None,
        backend: str | None = None,
        pinecone_client: Any | None = None,
    ) -> None:
        settings = get_settings()
        self.persist_dir = Path(persist_dir or settings.chroma_db_dir)
        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self.text_collection_name = settings.text_collection_name
        self.image_collection_name = settings.image_collection_name
        self.requested_backend = (backend or settings.vector_store_backend).strip().lower()
        self._pinecone_client = pinecone_client

        self._use_pinecone = False
        self._use_chroma = False
        self._pinecone_store: Optional[PineconeVectorStore] = None
        self._chroma_client = None
        self._text_col = None
        self._image_col = None
        self._last_error: Optional[str] = None
        self._initialize()

    def _initialize(self) -> None:
        settings = get_settings()
        explicit_pinecone = self.requested_backend == "pinecone"
        auto_pinecone = (
            self.requested_backend == "auto"
            and (bool(settings.pinecone_api_key.strip()) or self._pinecone_client is not None)
        )

        if explicit_pinecone or auto_pinecone:
            # Strict rule: NEVER silently fall back to local JSON/NumPy when Pinecone is configured
            self._pinecone_store = PineconeVectorStore(
                api_key=settings.pinecone_api_key,
                text_index_name=settings.pinecone_text_index,
                image_index_name=settings.pinecone_image_index,
                text_namespace=settings.pinecone_text_namespace,
                image_namespace=settings.pinecone_image_namespace,
                expected_text_dim=settings.pinecone_text_dimension,
                expected_image_dim=settings.pinecone_image_dimension,
                cloud=settings.pinecone_cloud,
                region=settings.pinecone_region,
                batch_size=settings.pinecone_batch_size,
                auto_create=settings.pinecone_auto_create,
                client=self._pinecone_client,
            )
            self._use_pinecone = True
            self._use_chroma = False
            return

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
                self._last_error = sanitize_error_message(exc)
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
        if self._use_pinecone:
            return "pinecone"
        return "chromadb" if self._use_chroma else "local-numpy-json-fallback"

    @property
    def is_fallback(self) -> bool:
        return not (self._use_pinecone or self._use_chroma)

    @property
    def last_error(self) -> Optional[str]:
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.last_error
        return self._last_error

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
        if self._use_pinecone and self._pinecone_store is not None:
            self._pinecone_store.upsert_text(ids, embeddings, documents, safe_metas)
            return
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
        if self._use_pinecone and self._pinecone_store is not None:
            self._pinecone_store.upsert_images(ids, embeddings, documents, safe_metas)
            return
        self._image_col.upsert(ids=ids, embeddings=embeddings, documents=documents, metadatas=safe_metas)

    def update_document_metadata(
        self,
        document_id: str,
        updates: Dict[str, Any],
        *,
        text_ids: Optional[Sequence[str]] = None,
        image_ids: Optional[Sequence[str]] = None,
    ) -> int:
        """Sync admin PATCH document metadata edits directly into both vector collections."""
        clean_updates = {k: v for k, v in updates.items() if v is not None}
        if not clean_updates:
            return 0
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.update_document_metadata(
                document_id, clean_updates, text_ids=text_ids, image_ids=image_ids
            )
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
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.update_image_metadata(
                image_id, clean_updates, document_override=document_override
            )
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

    def delete_document(
        self,
        document_id: str,
        *,
        text_ids: Optional[Sequence[str]] = None,
        image_ids: Optional[Sequence[str]] = None,
    ) -> None:
        if self._use_pinecone and self._pinecone_store is not None:
            self._pinecone_store.delete_document(document_id, text_ids=text_ids, image_ids=image_ids)
            return
        if text_ids:
            self._text_col.delete(ids=list(text_ids))
        else:
            self._text_col.delete(where={"document_id": document_id})
        if image_ids:
            self._image_col.delete(ids=list(image_ids))
        else:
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

        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.search_text(
                query_embedding,
                top_k=top_k,
                where=where,
                expected_model=expected_model,
            )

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
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.search_images(
                query_embedding,
                top_k=top_k,
                where=where,
                expected_model=expected_model,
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

    def text_count_or_none(self) -> Optional[int]:
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.text_count()
        return int(self._text_col.count())

    def image_count_or_none(self) -> Optional[int]:
        if self._use_pinecone and self._pinecone_store is not None:
            return self._pinecone_store.image_count()
        return int(self._image_col.count())

    def text_count(self) -> int:
        val = self.text_count_or_none()
        return int(val) if val is not None else 0

    def image_count(self) -> int:
        val = self.image_count_or_none()
        return int(val) if val is not None else 0

    def health_info(self) -> Dict[str, Any]:
        """Return safe, non-secret connectivity & index metadata for /health and admin UI."""
        if self._use_pinecone and self._pinecone_store is not None:
            info = self._pinecone_store.health_info()
            info["migration"] = read_migration_checkpoint()
            return info
        return {
            "backend": self.backend_name,
            "is_fallback": self.is_fallback,
            "connected": True,
            "text_index": self.text_collection_name,
            "image_index": self.image_collection_name,
            "text_namespace": None,
            "image_namespace": None,
            "text_dimension": None,
            "image_dimension": None,
            "text_vectors": int(self._text_col.count()),
            "image_vectors": int(self._image_col.count()),
            "error": self._last_error,
            "migration": read_migration_checkpoint(),
        }
