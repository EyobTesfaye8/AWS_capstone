"""Unit & integration tests for SigLIP multimodal retrieval integration, provenance, and safety."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_pipeline
from app.core.config import get_settings
from app.database.session import dispose_db, init_db
from app.services.image_embedding import ImageEmbeddingService
from app.services.vector_store import VectorStoreService

SIGLIP_LOCAL = Path(r"D:\my project\FarmPlant\models\siglip-base-patch16-224")
BGE_LOCAL = Path(r"D:\my project\FarmPlant\models\bge-m3")
SAMPLE_TLB_IMG = Path(
    r"D:\my project\FarmPlant\AWS_capstone\services\rag-service\storage\extracted_images\maize\doc-maize-ad64aad8_p6_img2.png"
)


def test_siglip_feature_tensor_helper_handles_tensor_and_output_object():
    class _FakeOutput:
        def __init__(self, t):
            self.pooler_output = t

    arr = np.ones((1, 768), dtype=np.float32)
    assert ImageEmbeddingService._extract_feature_tensor(_FakeOutput(arr)) is arr
    assert ImageEmbeddingService._extract_feature_tensor(arr) is arr


def test_image_and_text_collections_remain_strictly_separate(tmp_path: Path):
    vs = VectorStoreService(tmp_path / "chroma", backend="local_numpy")
    vs.upsert_text_vectors(
        ids=["t1"],
        embeddings=[[1.0] * 1024],
        documents=["Turcicum leaf blight text chunk"],
        metadatas=[{"document_id": "d1", "crop": "maize", "page_number": 6, "embedding_model": "bge-m3"}],
    )
    vs.upsert_image_vectors(
        ids=["i1"],
        embeddings=[[0.5] * 768],
        documents=["Figure 5: Symptoms of turcicum leaf blight"],
        metadatas=[
            {
                "document_id": "d1",
                "image_id": "i1",
                "crop": "maize",
                "page_number": 6,
                "disease": "turcicum leaf blight",
                "embedding_model": "siglip",
                "image_embedding_model": "siglip",
                "embedding_dimension": 768,
            }
        ],
    )
    assert vs.text_count() == 1
    assert vs.image_count() == 1
    # Cross-space query returns ZERO hits (guarded by dim + embedding_model)
    assert vs.search_text([0.5] * 768, expected_model="siglip") == []
    assert vs.search_images([1.0] * 1024, expected_model="bge-m3") == []


def test_search_text_to_image_endpoint_and_invalid_image_handling(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    storage_dir = tmp_path / "storage"
    chroma_dir = tmp_path / "chroma_db"
    db_url = f"sqlite:///{(storage_dir / 'meta.db').as_posix()}"
    monkeypatch.setenv("STORAGE_DIR", str(storage_dir))
    monkeypatch.setenv("CHROMA_DB_DIR", str(chroma_dir))
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("TEXT_EMBEDDING_BACKEND", "local_fallback")
    monkeypatch.setenv("IMAGE_EMBEDDING_BACKEND", "local_fallback")
    monkeypatch.setenv("VECTOR_STORE_BACKEND", "local_numpy")
    monkeypatch.setenv("OCR_PROVIDER", "disabled")
    monkeypatch.setenv("LLM_PROVIDER", "disabled")
    monkeypatch.setenv("VLM_PROVIDER", "disabled")

    get_settings.cache_clear()
    get_pipeline.cache_clear()
    init_db(db_url)
    try:
        from app.main import create_app

        client = TestClient(create_app())
        # Empty query -> 422 validation error
        assert client.post("/api/v1/search/text-to-image", json={"query": ""}).status_code == 422
        # Valid query on fallback embedder -> 200 with honest empty results & is_fallback=True
        resp = client.post("/api/v1/search/text-to-image", json={"query": "turcicum leaf blight", "crop": "maize"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["is_fallback"] is True
        assert body["results"] == []

        # Invalid image upload -> 400
        bad = client.post(
            "/api/v1/search/image",
            files={"image": ("bad.txt", b"not an image", "text/plain")},
        )
        assert bad.status_code == 400

        # Empty image upload -> 400
        empty = client.post(
            "/api/v1/search/image",
            files={"image": ("empty.png", b"", "image/png")},
        )
        assert empty.status_code == 400
    finally:
        dispose_db()
        get_settings.cache_clear()
        get_pipeline.cache_clear()


@pytest.mark.skipif(not (SIGLIP_LOCAL / "model.safetensors").exists(), reason="Local SigLIP weights not downloaded")
def test_real_siglip_inference_and_shared_space():
    emb = ImageEmbeddingService(backend="auto", model_name=str(SIGLIP_LOCAL))
    assert emb.is_fallback is False
    assert emb.active_backend == "siglip"
    assert emb.supports_text_to_image is True
    assert emb.dimensions == 768

    img_vec = np.asarray(emb.embed_image_path(SAMPLE_TLB_IMG), dtype=np.float32)
    txt_rel = np.asarray(emb.embed_text_query("maize leaf with turcicum leaf blight lesions"), dtype=np.float32)
    txt_oos = np.asarray(emb.embed_text_query("a red sports car parked in a city garage"), dtype=np.float32)

    assert img_vec.shape == txt_rel.shape == (emb.dimensions,)
    assert abs(float(np.linalg.norm(img_vec)) - 1.0) < 1e-3
    assert abs(float(np.linalg.norm(txt_rel)) - 1.0) < 1e-3
    # Shared image-text space must rank maize disease caption above unrelated car query!
    assert float(np.dot(img_vec, txt_rel)) > float(np.dot(img_vec, txt_oos))


def test_hybrid_rrf_image_fusion_suppresses_wrong_disease_figures(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Verify SigLIP T2I + figure-link RRF fusion keeps matching-disease figures and drops wrong-disease ones."""
    from app.models.document import DocumentRecord, ExtractedImageRecord, TextChunkRecord
    from app.services.retrieval import MultimodalRetrievalService
    from app.services.text_embedding import TextEmbeddingService
    from app.schemas.rag_response import RetrievedImage

    storage_dir = tmp_path / "storage"
    chroma_dir = tmp_path / "chroma_db"
    db_url = f"sqlite:///{(storage_dir / 'rrf_test.db').as_posix()}"
    monkeypatch.setenv("STORAGE_DIR", str(storage_dir))
    monkeypatch.setenv("CHROMA_DB_DIR", str(chroma_dir))
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()
    init_db(db_url)
    from app.database.session import get_session_factory

    try:
        with get_session_factory()() as db:
            db.add(DocumentRecord(id="d1", title="Maize Guide", filename="m.pdf", file_hash="h1", storage_path="m.pdf", crop="maize", document_type="disease_management", status="INDEXED", page_count=6))
            db.add(ExtractedImageRecord(id="im_gls", document_id="d1", original_pdf_filename="m.pdf", page_number=5, image_path="g.png", crop="maize", figure_number="Figure 3", original_caption="Figure 3: Symptoms of gray leaf spot maize disease.", nearby_text="Gray leaf spot"))
            db.add(ExtractedImageRecord(id="im_tlb1", document_id="d1", original_pdf_filename="m.pdf", page_number=6, image_path="t1.png", crop="maize", figure_number="Figure 5", original_caption="Figure 5: Symptoms of turcicum leaf blight maize disease.", nearby_text="Turcicum leaf blight"))
            db.add(ExtractedImageRecord(id="im_tlb2", document_id="d1", original_pdf_filename="m.pdf", page_number=6, image_path="t2.png", crop="maize", figure_number="Figure 5", original_caption="Figure 5: Symptoms of turcicum leaf blight maize disease.", nearby_text="Turcicum leaf blight"))
            db.add(TextChunkRecord(id="c1", document_id="d1", collection="agricultural_text", crop="maize", document_type="disease_management", page_number=6, section_title="Turcicum Leaf Blight", source_filename="m.pdf", text="Turcicum leaf blight symptoms on maize leaves.", linked_asset_id="im_tlb1"))
            db.commit()

            te = TextEmbeddingService("local_fallback")
            ie = ImageEmbeddingService("local_fallback")
            vs = VectorStoreService(chroma_dir, backend="local_numpy")
            vs.upsert_text_vectors(["c1"], te.embed_texts(["Turcicum leaf blight symptoms on maize leaves."]), ["Turcicum leaf blight symptoms on maize leaves."], [{"document_id": "d1", "crop": "maize", "page_number": 6, "embedding_model": te.model_identifier}])

            svc = MultimodalRetrievalService(vs, te, ie)
            # Simulate SigLIP T2I returning wrong-disease im_gls #1 and right-disease im_tlb2 #2
            svc.image_embedder._is_fallback = False
            svc.image_embedder._model = object()
            svc.image_embedder._processor = object()
            svc.search_images_by_text = lambda *_a, **_kw: [
                RetrievedImage(image_id="im_gls", document_id="d1", document_title="Maize Guide", crop="maize", page_number=5, caption="Figure 3: Symptoms of gray leaf spot maize disease.", image_path="g.png", score=0.16, retrieval_method="siglip_text_to_image"),
                RetrievedImage(image_id="im_tlb2", document_id="d1", document_title="Maize Guide", crop="maize", page_number=6, caption="Figure 5: Symptoms of turcicum leaf blight maize disease.", image_path="t2.png", score=0.15, retrieval_method="siglip_text_to_image"),
                RetrievedImage(image_id="im_tlb1", document_id="d1", document_title="Maize Guide", crop="maize", page_number=6, caption="Figure 5: Symptoms of turcicum leaf blight maize disease.", image_path="t1.png", score=0.14, retrieval_method="siglip_text_to_image"),
            ]
            _chunks, imgs, _cnt = svc.hybrid_retrieve(db, question="Symptoms of turcicum leaf blight in maize", crop="maize", top_k=5, include_images=True)
            assert len(imgs) == 2
            assert {im.image_id for im in imgs} == {"im_tlb1", "im_tlb2"}
            assert all(im.retrieval_method == "hybrid_rrf_siglip_and_figure_link" for im in imgs)
    finally:
        dispose_db()
        get_settings.cache_clear()
