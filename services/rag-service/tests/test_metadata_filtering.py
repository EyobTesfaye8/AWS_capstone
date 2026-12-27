"""Metadata filtering, PATCH vector sync, model-ID compatibility, compat routes, and auth tests."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_pipeline
from app.core.config import get_settings
from app.database.session import dispose_db, init_db
from app.services.text_embedding import TextEmbeddingService
from app.services.vector_store import VectorStoreService


def _simple_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((50, 72), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture()
def isolated_app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
    monkeypatch.setenv("VLM_PROVIDER", "disabled")
    monkeypatch.setenv("LLM_PROVIDER", "disabled")
    monkeypatch.setenv("RERANKER_BACKEND", "heuristic")
    monkeypatch.setenv("ADMIN_API_KEY", "")

    get_settings.cache_clear()
    get_pipeline.cache_clear()
    settings = get_settings()
    settings.ensure_directories()
    init_db(db_url)
    yield tmp_path, settings
    dispose_db()
    get_settings.cache_clear()
    get_pipeline.cache_clear()


def test_vector_store_model_id_guard_and_case_insensitive_filter(isolated_app):
    _tmp, settings = isolated_app
    emb = TextEmbeddingService("local_fallback")
    vs = VectorStoreService(settings.chroma_db_dir, backend="local_numpy")

    vs.upsert_text_vectors(
        ids=["c1", "c2"],
        embeddings=emb.embed_texts(["tomato late blight lesions", "maize gray leaf spot"]),
        documents=["tomato late blight lesions", "maize gray leaf spot"],
        metadatas=[
            {"document_id": "d1", "crop": "Tomato", "disease": "Late Blight", "is_reference": False, "embedding_model": "model-A"},
            {"document_id": "d2", "crop": "maize", "disease": "Gray Leaf Spot", "is_reference": True, "embedding_model": "model-A"},
        ],
    )
    hits = vs.search_text(emb.embed_query("late blight"), top_k=5, crop="tomato", disease="late blight", expected_model="model-A")
    assert [h.id for h in hits] == ["c1"]

    # Reference excluded by default
    all_hits = vs.search_text(emb.embed_query("gray leaf spot"), top_k=5, exclude_references=True, expected_model="model-A")
    assert all(h.id != "c2" for h in all_hits)

    # Incompatible embedding model must NOT silently return stale vectors
    mismatch_hits = vs.search_text(emb.embed_query("late blight"), top_k=5, expected_model="model-B")
    assert mismatch_hits == []


def test_patch_sync_compat_put_and_admin_auth(isolated_app, monkeypatch: pytest.MonkeyPatch):
    from app.main import create_app

    app = create_app()
    client = TestClient(app)

    pdf_bytes = _simple_pdf("Late blight management using resistant tomato cultivars and wider plant spacing.")
    up = client.post(
        "/api/v1/documents/upload",
        files={"file": ("lb_tomato.pdf", pdf_bytes, "application/pdf")},
        data={"title": "lb_tomato", "crop": "tomato", "disease": "Late Blight"},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    proc = client.post(f"/api/v1/documents/{doc_id}/process", json={"run_sync": True})
    assert proc.status_code == 200

    # PATCH crop from tomato -> potato must sync vector store immediately
    patched = client.patch(f"/api/v1/documents/{doc_id}", json={"crop": "potato"})
    assert patched.status_code == 200
    assert patched.json()["crop"] == "potato"

    potato_hits = client.post("/api/v1/search/text", json={"query": "late blight", "crop": "potato"}).json()["results"]
    tomato_hits = client.post("/api/v1/search/text", json={"query": "late blight", "crop": "tomato"}).json()["results"]
    assert len(potato_hits) >= 1
    assert len(tomato_hits) == 0

    # Express compat PUT /documents/{id} works
    put_resp = client.put(f"/documents/{doc_id}", json={"source_title": "Updated Potato Guide", "crop": "tomato"})
    assert put_resp.status_code == 200
    assert put_resp.json()["source_title"] == "Updated Potato Guide"

    # Express compat GET /protocols accepts growth_stage
    proto_resp = client.get("/protocols", params={"q": "late blight", "crop": "tomato", "growth_stage": "flowering"})
    assert proto_resp.status_code == 200
    assert len(proto_resp.json()["results"]) >= 1

    # When ADMIN_API_KEY is configured, PATCH must enforce auth
    monkeypatch.setenv("ADMIN_API_KEY", "secret-key-123")
    get_settings.cache_clear()
    unauth = client.patch(f"/api/v1/documents/{doc_id}", json={"crop": "maize"})
    assert unauth.status_code == 401
    authed = client.patch(
        f"/api/v1/documents/{doc_id}",
        json={"crop": "maize"},
        headers={"X-API-Key": "secret-key-123"},
    )
    assert authed.status_code == 200
