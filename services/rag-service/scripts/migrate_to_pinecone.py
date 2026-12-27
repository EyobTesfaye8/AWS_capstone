"""
Idempotent migration script: Local FarmPlant vector store (Chroma/JSON backup) -> Pinecone Serverless.

Features:
  - ZERO embedding regeneration (reuses existing real 1024-d BGE-M3 & 768-d SigLIP vectors).
  - Deterministic ASCII-safe vector IDs.
  - SHA-256 fingerprinting to skip unchanged vectors on re-runs (free-tier write-unit friendly).
  - Atomic checkpoint/resume JSON tracking migrated, skipped, and failed records.
  - Strict metadata trimming (<36 KB/vector, safely below Pinecone's 40 KB limit).
  - Retry with exponential backoff on transient API failures.
  - NEVER deletes local vector files or prints API keys.

Usage:
  # Dry-run validation (no API key required, no network calls):
  python scripts/migrate_to_pinecone.py --dry-run

  # Real migration (requires PINECONE_API_KEY in environment or .env):
  python scripts/migrate_to_pinecone.py --create-indexes --batch-size 50 --verify
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.core.config import get_settings
from app.services.vector_store import (
    PINECONE_METADATA_SAFE_BYTES,
    PineconeVectorStore,
    deterministic_vector_id,
    sanitize_error_message,
    trim_metadata_for_pinecone,
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _record_fingerprint(vec_id: str, values: List[float], metadata: Dict[str, Any]) -> str:
    h = hashlib.sha256()
    h.update(vec_id.encode("utf-8"))
    # Include vector values rounded to 6 decimals + canonical metadata JSON
    h.update(json.dumps([round(float(x), 6) for x in values], separators=(",", ":")).encode("utf-8"))
    h.update(json.dumps(metadata, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return h.hexdigest()


def _load_checkpoint(path: Path) -> Dict[str, Any]:
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {
        "status": "not_started",
        "dry_run": False,
        "updated_at": None,
        "text_index": None,
        "image_index": None,
        "text": {"migrated": {}, "failed": {}, "skipped_count": 0},
        "images": {"migrated": {}, "failed": {}, "skipped_count": 0},
    }


def _save_checkpoint(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload["updated_at"] = _utc_now_iso()
    raw = json.dumps(payload, ensure_ascii=False, indent=2)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=".pc_ckpt_", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(raw)
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _load_local_collection(file_path: Path) -> Dict[str, Dict[str, Any]]:
    if not file_path.exists():
        raise FileNotFoundError(f"Local vector file not found: {file_path}")
    raw = json.loads(file_path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Unexpected JSON structure in {file_path}; expected dict keyed by vector ID.")
    return raw


def prepare_vectors(
    records: Dict[str, Dict[str, Any]],
    *,
    expected_dim: int,
    include_text_preview: bool,
) -> Tuple[List[Dict[str, Any]], Dict[str, str], Dict[str, Any]]:
    """
    Validate and convert local JSON records into Pinecone upsert payloads.
    Returns (prepared_items, failed_map, stats).
    """
    prepared: List[Dict[str, Any]] = []
    failed: Dict[str, str] = {}
    seen_ids: set[str] = set()
    duplicate_ids = 0
    max_meta_bytes = 0
    models_seen: Dict[str, int] = {}

    for raw_id, rec in sorted(records.items()):
        try:
            emb = rec.get("embedding")
            if not isinstance(emb, list) or len(emb) != expected_dim:
                actual = len(emb) if isinstance(emb, list) else type(emb).__name__
                raise ValueError(f"Invalid dimension: expected {expected_dim}, got {actual}")

            floats: List[float] = []
            sq_sum = 0.0
            for val in emb:
                f = float(val)
                if not math.isfinite(f):
                    raise ValueError("Vector contains NaN or Infinity.")
                floats.append(f)
                sq_sum += f * f
            if sq_sum <= 0.0:
                raise ValueError("Vector has zero L2 norm.")

            vec_id = deterministic_vector_id(raw_id)
            if vec_id in seen_ids:
                duplicate_ids += 1
                raise ValueError(f"Deterministic ID collision for '{raw_id}' -> '{vec_id}'")
            seen_ids.add(vec_id)

            raw_meta = dict(rec.get("metadata") or {})
            raw_doc = str(rec.get("document") or "")
            safe_meta = trim_metadata_for_pinecone(
                {**raw_meta, "embedding_dim": expected_dim},
                document=raw_doc,
                include_text_preview=include_text_preview,
                max_bytes=PINECONE_METADATA_SAFE_BYTES,
            )
            meta_bytes = len(json.dumps(safe_meta, ensure_ascii=False).encode("utf-8"))
            max_meta_bytes = max(max_meta_bytes, meta_bytes)
            family = str(safe_meta.get("model_family") or safe_meta.get("embedding_model") or "unknown")
            models_seen[family] = models_seen.get(family, 0) + 1

            fp = _record_fingerprint(vec_id, floats, safe_meta)
            prepared.append(
                {
                    "id": vec_id,
                    "raw_id": raw_id,
                    "values": floats,
                    "metadata": safe_meta,
                    "fingerprint": fp,
                    "meta_bytes": meta_bytes,
                }
            )
        except Exception as exc:
            failed[raw_id] = str(exc)

    stats = {
        "source_count": len(records),
        "valid_count": len(prepared),
        "invalid_count": len(failed),
        "duplicate_ids": duplicate_ids,
        "max_metadata_bytes": max_meta_bytes,
        "models": models_seen,
    }
    return prepared, failed, stats


def _upsert_with_retry(
    upsert_fn: Callable[[List[Dict[str, Any]]], None],
    batch: List[Dict[str, Any]],
    *,
    max_retries: int = 3,
    secret: str = "",
) -> Tuple[bool, Optional[str]]:
    payload = [{"id": item["id"], "values": item["values"], "metadata": item["metadata"]} for item in batch]
    last_err: Optional[str] = None
    for attempt in range(1, max_retries + 1):
        try:
            upsert_fn(payload)
            return True, None
        except Exception as exc:
            last_err = sanitize_error_message(exc, secret)
            if attempt < max_retries:
                time.sleep(min(8.0, 0.5 * (2 ** (attempt - 1))))
    return False, last_err


def migrate_section(
    section_key: str,
    prepared: List[Dict[str, Any]],
    validation_failed: Dict[str, str],
    checkpoint: Dict[str, Any],
    checkpoint_path: Path,
    *,
    batch_size: int,
    dry_run: bool,
    upsert_fn: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
    secret: str = "",
    persist_checkpoint: bool = True,
) -> Dict[str, Any]:
    sec = checkpoint.setdefault(section_key, {"migrated": {}, "failed": {}, "skipped_count": 0})
    migrated: Dict[str, str] = dict(sec.get("migrated") or {})
    failed: Dict[str, str] = dict(validation_failed)

    to_upload: List[Dict[str, Any]] = []
    skipped = 0
    for item in prepared:
        prev_fp = migrated.get(item["id"])
        if prev_fp == item["fingerprint"]:
            skipped += 1
        else:
            to_upload.append(item)

    uploaded = 0
    if not dry_run and upsert_fn is not None:
        for start in range(0, len(to_upload), batch_size):
            batch = to_upload[start : start + batch_size]
            ok, err = _upsert_with_retry(upsert_fn, batch, secret=secret)
            if ok:
                for item in batch:
                    migrated[item["id"]] = item["fingerprint"]
                    failed.pop(item["raw_id"], None)
                    failed.pop(item["id"], None)
                uploaded += len(batch)
            else:
                for item in batch:
                    failed[item["id"]] = err or "Unknown upsert error"
            sec["migrated"] = migrated
            sec["failed"] = failed
            sec["skipped_count"] = skipped
            checkpoint[section_key] = sec
            if persist_checkpoint:
                _save_checkpoint(checkpoint_path, checkpoint)
    else:
        uploaded = 0

    return {
        "valid": len(prepared),
        "to_upload": len(to_upload),
        "uploaded": uploaded,
        "skipped": skipped,
        "failed": len(failed),
    }


def run_migration(
    *,
    text_source: Path,
    image_source: Path,
    checkpoint_path: Path,
    batch_size: int = 50,
    dry_run: bool = False,
    create_indexes: bool = False,
    verify: bool = False,
    store: Optional[PineconeVectorStore] = None,
) -> Dict[str, Any]:
    settings = get_settings()
    text_records = _load_local_collection(text_source)
    image_records = _load_local_collection(image_source)

    text_prepared, text_val_failed, text_stats = prepare_vectors(
        text_records,
        expected_dim=settings.pinecone_text_dimension,
        include_text_preview=True,
    )
    image_prepared, image_val_failed, image_stats = prepare_vectors(
        image_records,
        expected_dim=settings.pinecone_image_dimension,
        include_text_preview=False,
    )

    if dry_run:
        return {
            "mode": "dry_run",
            "status": "validated" if not (text_val_failed or image_val_failed) else "validation_errors",
            "text_index": settings.pinecone_text_index,
            "image_index": settings.pinecone_image_index,
            "text_stats": text_stats,
            "image_stats": image_stats,
            "text_failed_sample": dict(list(text_val_failed.items())[:5]),
            "image_failed_sample": dict(list(image_val_failed.items())[:5]),
            "batch_size": batch_size,
            "estimated_text_batches": math.ceil(len(text_prepared) / batch_size) if text_prepared else 0,
            "estimated_image_batches": math.ceil(len(image_prepared) / batch_size) if image_prepared else 0,
        }

    api_key = settings.pinecone_api_key.strip()
    pc_store = store or PineconeVectorStore(
        api_key=api_key,
        text_index_name=settings.pinecone_text_index,
        image_index_name=settings.pinecone_image_index,
        text_namespace=settings.pinecone_text_namespace,
        image_namespace=settings.pinecone_image_namespace,
        expected_text_dim=settings.pinecone_text_dimension,
        expected_image_dim=settings.pinecone_image_dimension,
        cloud=settings.pinecone_cloud,
        region=settings.pinecone_region,
        batch_size=batch_size,
        auto_create=create_indexes or settings.pinecone_auto_create,
    )

    checkpoint = _load_checkpoint(checkpoint_path)
    checkpoint["status"] = "in_progress"
    checkpoint["dry_run"] = False
    checkpoint["text_index"] = pc_store.text_index_name
    checkpoint["image_index"] = pc_store.image_index_name
    _save_checkpoint(checkpoint_path, checkpoint)

    text_res = migrate_section(
        "text",
        text_prepared,
        text_val_failed,
        checkpoint,
        checkpoint_path,
        batch_size=batch_size,
        dry_run=False,
        upsert_fn=lambda vecs: pc_store._text_index.upsert(vectors=vecs, namespace=pc_store.text_namespace),
        secret=api_key,
    )
    image_res = migrate_section(
        "images",
        image_prepared,
        image_val_failed,
        checkpoint,
        checkpoint_path,
        batch_size=batch_size,
        dry_run=False,
        upsert_fn=lambda vecs: pc_store._image_index.upsert(vectors=vecs, namespace=pc_store.image_namespace),
        secret=api_key,
    )

    has_failures = (text_res["failed"] + image_res["failed"]) > 0
    checkpoint["status"] = "completed_with_errors" if has_failures else "completed"
    _save_checkpoint(checkpoint_path, checkpoint)

    summary: Dict[str, Any] = {
        "mode": "live",
        "status": checkpoint["status"],
        "text_index": pc_store.text_index_name,
        "image_index": pc_store.image_index_name,
        "text_stats": text_stats,
        "image_stats": image_stats,
        "text_result": text_res,
        "image_result": image_res,
        "checkpoint_path": str(checkpoint_path),
    }

    if verify:
        verify_info: Dict[str, Any] = {
            "text_count": pc_store.text_count(),
            "image_count": pc_store.image_count(),
        }
        if text_prepared:
            t_hits = pc_store.search_text(text_prepared[0]["values"], top_k=3)
            verify_info["text_sample_top_id"] = t_hits[0].id if t_hits else None
            verify_info["text_sample_top_score"] = t_hits[0].score if t_hits else None
        if image_prepared:
            i_hits = pc_store.search_images(image_prepared[0]["values"], top_k=3)
            verify_info["image_sample_top_id"] = i_hits[0].id if i_hits else None
            verify_info["image_sample_top_score"] = i_hits[0].score if i_hits else None
        summary["verify"] = verify_info

    return summary


def main() -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Migrate FarmPlant local vectors to Pinecone Serverless.")
    parser.add_argument("--text-source", type=Path, default=settings.chroma_db_dir / f"{settings.text_collection_name}.json")
    parser.add_argument("--image-source", type=Path, default=settings.chroma_db_dir / f"{settings.image_collection_name}.json")
    parser.add_argument("--checkpoint", type=Path, default=settings.pinecone_migration_checkpoint_path)
    parser.add_argument("--batch-size", type=int, default=settings.pinecone_batch_size)
    parser.add_argument("--dry-run", action="store_true", help="Validate vectors & metadata without contacting Pinecone.")
    parser.add_argument("--create-indexes", action="store_true", help="Create Pinecone serverless indexes if missing.")
    parser.add_argument("--verify", action="store_true", help="Run sample count & query checks after migration.")
    args = parser.parse_args()

    try:
        result = run_migration(
            text_source=args.text_source,
            image_source=args.image_source,
            checkpoint_path=args.checkpoint,
            batch_size=max(1, min(100, args.batch_size)),
            dry_run=args.dry_run,
            create_indexes=args.create_indexes,
            verify=args.verify,
        )
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0 if result["status"] in ("validated", "completed") else 2
    except Exception as exc:
        print(f"ERROR: {sanitize_error_message(exc, settings.pinecone_api_key)}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
