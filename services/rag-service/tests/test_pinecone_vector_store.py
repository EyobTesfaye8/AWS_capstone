from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pytest
from fastapi.testclient import TestClient

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.core.config import get_settings, validate_runtime_config
from app.database.session import get_session_factory, init_db
from app.main import create_app
from app.models.document import DocumentRecord, ExtractedImageRecord, TextChunkRecord
from app.services.guardrails import apply_dosage_guard, validate_evidence
from app.services.image_embedding import ImageEmbeddingService
from app.services.query_understanding import analyze_query
from app.services.rag_pipeline import RagPipelineOrchestrator
from app.services.reranker import RerankerService
from app.services.retrieval import MultimodalRetrievalService
from app.services.text_embedding import TextEmbeddingService
from app.services.vector_store import (
    PINECONE_METADATA_SAFE_BYTES,
    VectorStoreService,
    canonical_model_family,
    deterministic_vector_id,
    sanitize_error_message,
    translate_where_to_pinecone_filter,
    trim_metadata_for_pinecone,
)
from scripts.migrate_to_pinecone import migrate_section, prepare_vectors, run_migration


def _match_pinecone_filter(meta: Dict[str, Any], flt: Optional[Dict[str, Any]]) -> bool:
    if not flt:
        return True
    for key, cond in flt.items():
        if key == "$and":
            if not all(_match_pinecone_filter(meta, c) for c in cond):
                return False
            continue
        if key == "$or":
            if not any(_match_pinecone_filter(meta, c) for c in cond):
                return False
            continue
        actual = meta.get(key)
        if isinstance(cond, dict):
            for op, expected in cond.items():
                if op == "$eq" and actual != expected:
                    return False
                if op == "$ne" and actual == expected:
                    return False
                if op == "$in" and actual not in expected:
                    return False
        elif actual != cond:
            return False
    return True


def _cosine(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    na = float(np.linalg.norm(va))
    nb = float(np.linalg.norm(vb))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return float(np.dot(va, vb) / (na * nb))


class FakePineconeIndex:
    def __init__(self, name: str, dimension: int) -> None:
        self.name = name
        self.dimension = dimension
        self.namespaces: Dict[str, Dict[str, Dict[str, Any]]] = {}
        self.upsert_calls: List[int] = []
        self.delete_calls: List[Dict[str, Any]] = []
        self.update_calls: List[Dict[str, Any]] = []
        self.fail_next_upsert = False
        self.fail_stats = False

    def upsert(self, vectors: List[Dict[str, Any]], namespace: str = "") -> Dict[str, Any]:
        if self.fail_next_upsert:
            self.fail_next_upsert = False
            raise RuntimeError("Transient 503 from Pinecone")
        self.upsert_calls.append(len(vectors))
        store = self.namespaces.setdefault(namespace, {})
        for v in vectors:
            if len(v["values"]) != self.dimension:
                raise ValueError(f"Dimension mismatch: {len(v['values'])} != {self.dimension}")
            store[v["id"]] = {"values": list(v["values"]), "metadata": dict(v.get("metadata") or {})}
        return {"upserted_count": len(vectors)}

    def query(
        self,
        vector: List[float],
        top_k: int = 5,
        include_metadata: bool = True,
        namespace: str = "",
        filter: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        store = self.namespaces.get(namespace, {})
        scored = []
        for item_id, rec in store.items():
            meta = rec["metadata"]
            if not _match_pinecone_filter(meta, filter):
                continue
            scored.append(
                {
                    "id": item_id,
                    "score": _cosine(vector, rec["values"]),
                    "metadata": dict(meta) if include_metadata else {},
                }
            )
        scored.sort(key=lambda m: m["score"], reverse=True)
        return {"matches": scored[:top_k], "namespace": namespace}

    def update(self, id: str, set_metadata: Dict[str, Any], namespace: str = "") -> Dict[str, Any]:
        self.update_calls.append({"id": id, "set_metadata": dict(set_metadata), "namespace": namespace})
        store = self.namespaces.get(namespace, {})
        if id in store:
            store[id]["metadata"].update(set_metadata)
        return {}

    def delete(
        self,
        ids: Optional[List[str]] = None,
        filter: Optional[Dict[str, Any]] = None,
        namespace: str = "",
    ) -> Dict[str, Any]:
        self.delete_calls.append({"ids": ids, "filter": filter, "namespace": namespace})
        store = self.namespaces.get(namespace, {})
        if ids is not None:
            for item_id in ids:
                store.pop(item_id, None)
        elif filter is not None:
            for item_id in [k for k, v in store.items() if _match_pinecone_filter(v["metadata"], filter)]:
                store.pop(item_id, None)
        return {}

    def describe_index_stats(self) -> Dict[str, Any]:
        if self.fail_stats:
            raise RuntimeError("Pinecone stats endpoint unavailable")
        ns_stats = {ns: {"vector_count": len(items)} for ns, items in self.namespaces.items()}
        total = sum(len(items) for items in self.namespaces.values())
        return {"dimension": self.dimension, "total_vector_count": total, "namespaces": ns_stats}


class FakePineconeClient:
    def __init__(self, indexes: Optional[Dict[str, int]] = None) -> None:
        self._indexes: Dict[str, FakePineconeIndex] = {
            name: FakePineconeIndex(name, dim) for name, dim in (indexes or {}).items()
        }
        self.created: List[Dict[str, Any]] = []

    def list_indexes(self) -> List[Dict[str, str]]:
        return [{"name": name} for name in self._indexes]

    def describe_index(self, name: str) -> Dict[str, Any]:
        idx = self._indexes[name]
        return {"name": name, "dimension": idx.dimension, "metric": "cosine"}

    def create_index(self, name: str, dimension: int, metric: str = "cosine", spec: Any = None) -> None:
        self.created.append({"name": name, "dimension": dimension, "metric": metric})
        self._indexes[name] = FakePineconeIndex(name, dimension)

    def Index(self, name: str) -> FakePineconeIndex:
        return self._indexes[name]


def _unit_vec(dim: int, seed: int = 0) -> List[float]:
    rng = np.random.default_rng(seed)
    v = rng.normal(size=dim).astype(np.float32)
    v /= np.linalg.norm(v)
    return v.tolist()


def _configure_pinecone_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'meta.db'}")
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setenv("CHROMA_DB_DIR", str(tmp_path / "chroma"))
    monkeypatch.setenv("VECTOR_STORE_BACKEND", "pinecone")
    monkeypatch.setenv("PINECONE_API_KEY", "pcsk_test_super_secret_1234567890")
    monkeypatch.setenv("PINECONE_TEXT_INDEX", "farmplant-text")
    monkeypatch.setenv("PINECONE_IMAGE_INDEX", "farmplant-images")
    monkeypatch.setenv("PINECONE_TEXT_DIMENSION", "1024")
    monkeypatch.setenv("PINECONE_IMAGE_DIMENSION", "768")
    monkeypatch.setenv("PINECONE_BATCH_SIZE", "2")
    monkeypatch.setenv("PINECONE_MIGRATION_CHECKPOINT_PATH", str(tmp_path / "storage" / "pc_ckpt.json"))
    get_settings.cache_clear()


class _StubTextEmbedder:
    active_backend = "transformers-direct"
    reported_model_name = "BAAI/bge-m3"
    model_identifier = "BAAI/bge-m3"
    is_fallback = False
    dimensions = 1024

    def __init__(self, vectors: Dict[str, List[float]], default_vec: List[float]) -> None:
        self._vectors = vectors
        self._default = default_vec

    def embed_query(self, text: str) -> List[float]:
        return self._vectors.get(text, self._default)

    def embed_texts(self, texts: List[str]) -> List[List[float]]:
        return [self.embed_query(t) for t in texts]


class _StubImageEmbedder:
    active_backend = "siglip"
    reported_model_name = "google/siglip-base-patch16-224"
    model_identifier = "google/siglip-base-patch16-224"
    is_fallback = False
    dimensions = 768
    supports_text_to_image = True

    def __init__(self, img_vec: List[float], text_vec: Optional[List[float]] = None) -> None:
        self._img_vec = img_vec
        self._text_vec = text_vec or img_vec

    def embed_image_path(self, _path: Path | str) -> List[float]:
        return self._img_vec

    def embed_text_query(self, _query: str) -> Optional[List[float]]:
        return self._text_vec


# 1 & 2. Connection, dimension verification, no silent fallback
def test_pinecone_connection_dimensions_and_no_silent_fallback(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _configure_pinecone_env(monkeypatch, tmp_path)

    # Wrong dimension MUST fail explicitly (no silent fallback to local JSON/NumPy)
    bad_client = FakePineconeClient({"farmplant-text": 384, "farmplant-images": 768})
    with pytest.raises(RuntimeError, match="dimension mismatch"):
        VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=bad_client)

    # Missing API key in explicit pinecone mode MUST fail explicitly
    monkeypatch.setenv("PINECONE_API_KEY", "")
    get_settings.cache_clear()
    with pytest.raises(RuntimeError, match="PINECONE_API_KEY"):
        VectorStoreService(tmp_path / "chroma", backend="pinecone")
    assert any("PINECONE_API_KEY" in w for w in validate_runtime_config(get_settings()))

    # Valid client connects with verified dimensions & is_fallback=False
    _configure_pinecone_env(monkeypatch, tmp_path)
    good_client = FakePineconeClient({"farmplant-text": 1024, "farmplant-images": 768})
    vs = VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=good_client)
    assert vs.backend_name == "pinecone"
    assert vs.is_fallback is False
    info = vs.health_info()
    assert info["connected"] is True
    assert info["text_dimension"] == 1024
    assert info["image_dimension"] == 768
    assert "pcsk_test_super_secret" not in json.dumps(info)


# 3, 4, 5, 6, 7. Upsert, search, separate spaces, metadata cap, canonical model guard, delete
def test_pinecone_upsert_search_metadata_and_delete(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _configure_pinecone_env(monkeypatch, tmp_path)
    client = FakePineconeClient({"farmplant-text": 1024, "farmplant-images": 768})
    vs = VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=client)

    v1 = _unit_vec(1024, 1)
    v2 = _unit_vec(1024, 2)
    v3 = _unit_vec(1024, 3)
    vs.upsert_text_vectors(
        ids=["doc1_p1_t1", "doc1_p2_ref", "doc2_p1_t1"],
        embeddings=[v1, v2, v3],
        documents=["Turcicum leaf blight symptoms " * 80, "References list", "Potato late blight guide"],
        metadatas=[
            {
                "document_id": "doc1",
                "crop": "Maize",
                "disease": "Turcicum leaf blight",
                "page_number": 1,
                "is_reference": False,
                "embedding_model": "D:/my project/FarmPlant/models/bge-m3",
            },
            {
                "document_id": "doc1",
                "crop": "maize",
                "is_reference": True,
                "embedding_model": "BAAI/bge-m3",
            },
            {
                "document_id": "doc2",
                "crop": "potato",
                "disease": "late blight",
                "page_number": 3,
                "is_reference": False,
                "embedding_model": "local-hash-v2-unicode-stopword",
            },
        ],
    )
    # Batched with batch_size=2 -> [2, 1]
    assert client._indexes["farmplant-text"].upsert_calls == [2, 1]
    assert vs.text_count() == 3

    # Image vectors live in a completely separate index (768-d)
    iv1 = _unit_vec(768, 10)
    vs.upsert_image_vectors(
        ids=["doc1_p2_img1"],
        embeddings=[iv1],
        documents=["Figure 1: Turcicum leaf blight lesions on maize"],
        metadatas=[
            {
                "document_id": "doc1",
                "image_id": "doc1_p2_img1",
                "crop": "maize",
                "disease": "turcicum leaf blight",
                "page_number": 2,
                "figure_number": "Figure 1",
                "caption": "Turcicum leaf blight lesions on maize",
                "nearby_text": "Long elongated lesions",
                "source_document": "Maize Diseases Ethiopia",
                "image_embedding_model": "D:\\my project\\FarmPlant\\models\\siglip-base-patch16-224",
            }
        ],
    )
    assert vs.image_count() == 1
    assert vs.text_count() == 3

    # Canonical model matching: cloud BAAI/bge-m3 matches migrated local D:/.../bge-m3,
    # while local-hash fallback vectors are excluded!
    hits = vs.search_text(v1, top_k=5, crop="maize", exclude_references=True, expected_model="BAAI/bge-m3")
    assert [h.id for h in hits] == ["doc1_p1_t1"]
    assert hits[0].score > 0.99
    assert len(hits[0].document) <= 1000  # Lean metadata preview

    # Image search matches migrated backslash Windows path against HF repo ID
    ihits = vs.search_images(iv1, top_k=3, crop="maize", expected_model="google/siglip-base-patch16-224")
    assert [h.id for h in ihits] == ["doc1_p2_img1"]
    assert ihits[0].metadata["figure_number"] == "Figure 1"
    assert ihits[0].metadata["page_number"] == 2

    # Wrong dimension rejected on query
    with pytest.raises(ValueError, match="dimension mismatch"):
        vs.search_text(_unit_vec(768, 1), top_k=3)

    # Metadata update + delete by exact IDs
    vs.update_document_metadata("doc1", {"disease": "gray leaf spot"}, text_ids=["doc1_p1_t1"], image_ids=["doc1_p2_img1"])
    assert client._indexes["farmplant-text"].namespaces["agricultural_text"]["doc1_p1_t1"]["metadata"]["disease"] == "gray leaf spot"
    vs.delete_document("doc1", text_ids=["doc1_p1_t1", "doc1_p2_ref"], image_ids=["doc1_p2_img1"])
    assert vs.text_count() == 1
    assert vs.image_count() == 0

    # Metadata trimming cap & secret sanitization & filter translation
    trimmed = trim_metadata_for_pinecone({"nearby_text": "x" * 50_000, "blob": b"binary"}, document="y" * 50_000, include_text_preview=True)
    assert "blob" not in trimmed
    assert len(json.dumps(trimmed).encode("utf-8")) <= PINECONE_METADATA_SAFE_BYTES
    assert deterministic_vector_id("doc-maize_p1_t1") == "doc-maize_p1_t1"
    assert deterministic_vector_id("የበቆሎ ዝገት") == deterministic_vector_id("የበቆሎ ዝገት")
    assert canonical_model_family("D:/my project/FarmPlant/models/bge-m3") == "baai/bge-m3"
    assert "pcsk_" not in sanitize_error_message("bad key pcsk_abc123456789xyz")
    assert translate_where_to_pinecone_filter({"$and": [{"crop": "Maize"}, {"is_reference": {"$ne": True}}]}) == {
        "$and": [{"crop": {"$eq": "maize"}}, {"is_reference": {"$ne": True}}]
    }


# 6 & 8. Idempotent migration + checkpoint/resume across transient failures
def test_migration_idempotency_and_checkpoint_resume(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _configure_pinecone_env(monkeypatch, tmp_path)
    text_file = tmp_path / "agricultural_text.json"
    img_file = tmp_path / "agricultural_images.json"
    ckpt_file = tmp_path / "pc_ckpt.json"

    text_records = {
        f"doc1_p{i}_t1": {
            "embedding": _unit_vec(1024, i),
            "document": f"Maize leaf blight chunk {i}",
            "metadata": {"document_id": "doc1", "crop": "maize", "page_number": i, "embedding_model": "BAAI/bge-m3"},
        }
        for i in range(1, 5)
    }
    img_records = {
        "doc1_p2_img1": {
            "embedding": _unit_vec(768, 99),
            "document": "Figure 1",
            "metadata": {
                "document_id": "doc1",
                "image_id": "doc1_p2_img1",
                "crop": "maize",
                "page_number": 2,
                "embedding_model": "google/siglip-base-patch16-224",
            },
        }
    }
    text_file.write_text(json.dumps(text_records), encoding="utf-8")
    img_file.write_text(json.dumps(img_records), encoding="utf-8")

    # Dry run validates everything with zero network calls
    dry = run_migration(text_source=text_file, image_source=img_file, checkpoint_path=ckpt_file, dry_run=True)
    assert dry["status"] == "validated"
    assert dry["text_stats"]["valid_count"] == 4
    assert dry["image_stats"]["valid_count"] == 1

    # Simulate partial batch failure: batch 1 (2 items) succeeds, batch 2 fails
    client = FakePineconeClient({"farmplant-text": 1024, "farmplant-images": 768})
    pc_store = VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=client)._pinecone_store
    assert pc_store is not None
    prepared, val_failed, _ = prepare_vectors(text_records, expected_dim=1024, include_text_preview=True)
    attempts = {"n": 0}

    def flaky_upsert(vecs: List[Dict[str, Any]]) -> None:
        attempts["n"] += 1
        if attempts["n"] >= 2:
            raise RuntimeError("Simulated outage")
        pc_store._text_index.upsert(vectors=vecs, namespace=pc_store.text_namespace)

    ckpt: Dict[str, Any] = {"status": "in_progress", "text": {"migrated": {}, "failed": {}, "skipped_count": 0}}
    first_pass = migrate_section("text", prepared, val_failed, ckpt, ckpt_file, batch_size=2, dry_run=False, upsert_fn=flaky_upsert)
    assert first_pass["uploaded"] == 2
    assert first_pass["failed"] == 2

    # Resume with healthy Pinecone -> skips 2 already migrated, uploads remaining 2!
    live1 = run_migration(
        text_source=text_file,
        image_source=img_file,
        checkpoint_path=ckpt_file,
        batch_size=2,
        verify=True,
        store=pc_store,
    )
    assert live1["status"] == "completed"
    assert live1["text_result"]["skipped"] == 2
    assert live1["text_result"]["uploaded"] == 2
    assert live1["image_result"]["uploaded"] == 1
    assert live1["verify"]["text_count"] == 4
    assert live1["verify"]["image_count"] == 1

    # Re-run unchanged -> 100% skipped (0 wasted write units!)
    live2 = run_migration(
        text_source=text_file,
        image_source=img_file,
        checkpoint_path=ckpt_file,
        batch_size=2,
        store=pc_store,
    )
    assert live2["text_result"]["skipped"] == 4
    assert live2["text_result"]["uploaded"] == 0
    assert live2["image_result"]["skipped"] == 1
    assert live2["image_result"]["uploaded"] == 0
    # Local backup JSON files untouched
    assert text_file.exists() and img_file.exists()


# 9, 10, 11, 12, 13, 14, 15, 16. Multilingual EN/AM/OM + SigLIP + Hybrid RRF + Reranker + Provenance + Safety
def test_multilingual_siglip_rrf_reranking_and_safety_over_pinecone(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _configure_pinecone_env(monkeypatch, tmp_path)
    init_db(f"sqlite:///{tmp_path / 'meta.db'}")
    client = FakePineconeClient({"farmplant-text": 1024, "farmplant-images": 768})
    vs = VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=client)

    tlb_vec = _unit_vec(1024, 11)
    img_vec = _unit_vec(768, 22)
    full_body = (
        "Turcicum leaf blight (Exserohilum turcicum) causes long cigar-shaped necrotic lesions on maize leaves. "
        "Field management includes resistant maize varieties and crop rotation in Ethiopia. "
        + ("Detailed scientific management note. " * 40)
    )
    assert len(full_body) > 1200  # Longer than Pinecone text_preview cap -> verifies DB hydration!

    with get_session_factory()() as db:
        db.add(
            DocumentRecord(
                id="doc-maize-1",
                title="Major Maize Diseases in Ethiopia",
                filename="maize_guide.pdf",
                file_hash="abc123",
                storage_path="storage/original_pdfs/maize_guide.pdf",
                file_size_bytes=1024,
                crop="maize",
                document_type="disease_management",
                disease="turcicum leaf blight",
                is_ethiopian_source=True,
                page_count=10,
                status="INDEXED",
                chunk_count=1,
                image_count=1,
            )
        )
        db.add(
            ExtractedImageRecord(
                id="doc-maize-1_p4_img1",
                document_id="doc-maize-1",
                original_pdf_filename="maize_guide.pdf",
                page_number=4,
                image_path="storage/extracted_images/maize/fig1.png",
                crop="maize",
                figure_number="Figure 4",
                original_caption="Figure 4: Turcicum leaf blight lesions on maize",
                nearby_text="Cigar-shaped necrotic lesions on maize leaves",
                verified_disease_label="turcicum leaf blight",
                is_verified=True,
                embedding_model="google/siglip-base-patch16-224",
            )
        )
        db.add(
            TextChunkRecord(
                id="doc-maize-1_p4_t1",
                document_id="doc-maize-1",
                collection="agricultural_text",
                modality="text",
                crop="maize",
                disease="turcicum leaf blight",
                document_type="disease_management",
                page_number=4,
                section_title="Turcicum Leaf Blight",
                source_filename="maize_guide.pdf",
                is_ethiopian_source=True,
                is_reference=False,
                linked_asset_id="doc-maize-1_p4_img1",
                embedding_model="BAAI/bge-m3",
                text=full_body,
                token_count=300,
            )
        )
        db.commit()

        vs.upsert_text_vectors(
            ids=["doc-maize-1_p4_t1"],
            embeddings=[tlb_vec],
            documents=[full_body],
            metadatas=[
                {
                    "document_id": "doc-maize-1",
                    "crop": "maize",
                    "disease": "turcicum leaf blight",
                    "page_number": 4,
                    "is_reference": False,
                    "is_ethiopian_source": True,
                    "embedding_model": "D:/my project/FarmPlant/models/bge-m3",
                }
            ],
        )
        vs.upsert_image_vectors(
            ids=["doc-maize-1_p4_img1"],
            embeddings=[img_vec],
            documents=["Figure 4: Turcicum leaf blight lesions on maize"],
            metadatas=[
                {
                    "document_id": "doc-maize-1",
                    "image_id": "doc-maize-1_p4_img1",
                    "crop": "maize",
                    "disease": "turcicum leaf blight",
                    "page_number": 4,
                    "figure_number": "Figure 4",
                    "caption": "Figure 4: Turcicum leaf blight lesions on maize",
                    "image_embedding_model": "google/siglip-base-patch16-224",
                }
            ],
        )

        # Deterministic reranker spy proving language-aware bypass stays intact
        reranker = RerankerService(backend="heuristic")
        retriever = MultimodalRetrievalService(
            vector_store=vs,
            text_embedder=_StubTextEmbedder({}, tlb_vec),  # type: ignore[arg-type]
            image_embedder=_StubImageEmbedder(img_vec),  # type: ignore[arg-type]
            reranker=reranker,
        )

        # EN query -> hybrid RRF fuses SigLIP T2I + figure link + full chunk hydration
        en_chunks, en_imgs, en_counts = retriever.hybrid_retrieve(
            db, question="maize turcicum leaf blight symptoms", crop="maize", top_k=3
        )
        assert en_chunks and en_chunks[0].content == full_body
        assert en_chunks[0].page_number == 4
        assert en_imgs and en_imgs[0].figure_number == "Figure 4"
        assert en_imgs[0].retrieval_method == "hybrid_rrf_siglip_and_figure_link"
        assert en_counts["dense_hits"] == 1

        # Amharic query -> preserves chunk + bypasses EN-only reranker + chunk-to-figure bridge
        am_q = "የበቆሎ ቅጠል ዝገት ምልክቶች ምንድን ናቸው?"
        am_qa = analyze_query(am_q, "maize")
        assert am_qa.language == "am"
        am_chunks, am_imgs, _ = retriever.hybrid_retrieve(db, question=am_q, crop="maize", top_k=3, query_analysis=am_qa)
        assert am_chunks and am_chunks[0].page_number == 4
        assert am_imgs and am_imgs[0].retrieval_method == "chunk_figure_link"

        # Afaan Oromo query -> preserves chunk + bypasses EN-only reranker
        om_q = "dhukkubni baala boqqolloo maali?"
        om_qa = analyze_query(om_q, "maize")
        assert om_qa.language == "om"
        om_chunks, _, _ = retriever.hybrid_retrieve(db, question=om_q, crop="maize", top_k=3, query_analysis=om_qa)
        assert om_chunks and om_chunks[0].chunk_id == "doc-maize-1_p4_t1"

        # Safety checks preserved: crop mismatch & dosage refusal
        mismatch = validate_evidence(analyze_query("tomato late blight symptoms", "tomato"), en_chunks)
        assert mismatch.crop_compatible is False
        assert mismatch.evidence_sufficient is False
        _guarded_ans, dosage_warnings = apply_dosage_guard(
            "Apply 50 ml/ha fungicide twice.",
            en_chunks[0].content,
        )
        assert len(dosage_warnings) >= 1


# 17. Admin dashboard API compatibility + no secret leakage + stats failure honesty
def test_admin_and_health_endpoints_with_pinecone(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _configure_pinecone_env(monkeypatch, tmp_path)
    init_db(f"sqlite:///{tmp_path / 'meta.db'}")
    client_pc = FakePineconeClient({"farmplant-text": 1024, "farmplant-images": 768})
    vs = VectorStoreService(tmp_path / "chroma", backend="pinecone", pinecone_client=client_pc)
    vs.upsert_text_vectors(
        ids=["c1"],
        embeddings=[_unit_vec(1024, 5)],
        documents=["Maize guide"],
        metadatas=[{"document_id": "d1", "crop": "maize", "embedding_model": "BAAI/bge-m3"}],
    )
    stub_pipeline = RagPipelineOrchestrator(
        vector_store=vs,
        text_embedder=_StubTextEmbedder({}, _unit_vec(1024, 5)),  # type: ignore[arg-type]
        image_embedder=_StubImageEmbedder(_unit_vec(768, 6)),  # type: ignore[arg-type]
    )

    from app.api.dependencies import get_pipeline

    app = create_app()
    app.dependency_overrides[get_pipeline] = lambda: stub_pipeline
    with TestClient(app) as tc:
        h = tc.get("/health")
        assert h.status_code == 200
        hdata = h.json()
        assert hdata["vector_store"]["backend"] == "pinecone"
        assert hdata["vector_store"]["connected"] is True
        assert hdata["vector_store"]["text_vectors"] == 1
        assert hdata["vector_store"]["image_vectors"] == 0
        assert "pcsk_test_super_secret" not in h.text

        vstats = tc.get("/api/v1/vectorstore/statistics")
        assert vstats.status_code == 200
        vdata = vstats.json()
        assert vdata["vector_store_backend"] == "pinecone"
        assert vdata["vector_counts_available"] is True
        assert vdata["text_index_name"] == "farmplant-text"
        assert vdata["image_index_name"] == "farmplant-images"

        # Simulate Pinecone stats outage -> MUST report unavailable/degraded honestly, never fabricate!
        client_pc._indexes["farmplant-text"].fail_stats = True
        client_pc._indexes["farmplant-images"].fail_stats = True
        h2 = tc.get("/health").json()
        assert h2["status"] == "degraded"
        assert h2["vector_store"]["connected"] is False
        assert h2["vector_store"]["text_vectors"] is None
        kb = tc.get("/api/v1/admin/knowledge-base/status").json()
        assert kb["connected"] is False
        assert kb["text_vectors"] is None
        assert kb["last_error"] is not None
        assert "pcsk_test_super_secret" not in json.dumps(kb)
