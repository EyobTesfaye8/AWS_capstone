"""Comprehensive end-to-end tests for the Linked Farm Multimodal RAG backend."""

from __future__ import annotations

import io
from pathlib import Path

import fitz
import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_pipeline
from app.core.config import get_settings
from app.database.session import dispose_db, init_db
from app.services.citation_formatter import format_citation
from app.services.image_embedding import ImageEmbeddingService
from app.services.image_extractor import extract_images_from_pdf
from app.services.ocr_service import OcrService
from app.services.pdf_loader import store_original_pdf, validate_pdf_bytes
from app.services.rag_pipeline import RagPipelineOrchestrator
from app.services.table_extractor import extract_tables_from_pdf
from app.services.text_chunking import (
    build_image_caption_chunks,
    build_table_chunks,
    chunk_document_text,
)
from app.services.text_embedding import TextEmbeddingService
from app.services.text_extractor import extract_text_from_pdf
from app.services.vector_store import VectorStoreService


def _make_sample_image_bytes(color: tuple[int, int, int] = (34, 139, 34), size: tuple[int, int] = (160, 160)) -> bytes:
    w, h = size
    buf = bytearray()
    for y in range(h):
        for x in range(w):
            if (x - y) % 16 < 3:
                buf.extend((140, 80, 30))
            else:
                buf.extend(color)
    pix = fitz.Pixmap(fitz.csRGB, w, h, bytes(buf), False)
    return pix.tobytes("png")


def _create_rich_test_pdf(path: Path) -> bytes:
    """Create a synthetic 2-page PDF containing text, headings, caption, embedded image, table, and a sparse page."""
    doc = fitz.open()

    # Page 1: Digital text + heading + caption + embedded image + drawn table
    p1 = doc.new_page(width=612, height=792)
    p1.insert_text((50, 60), "Late Blight Management in Ethiopian Tomatoes", fontsize=16)
    p1.insert_text(
        (50, 95),
        "Phytophthora infestans causes water-soaked lesions on tomato leaflet margins "
        "under cool humid conditions in the Ethiopian highlands. Early scouting and "
        "sanitation reduce disease spread across smallholder plots.\n"
        "Figure 1: Tomato leaflet showing late blight lesions.",
        fontsize=11,
    )
    img_bytes = _make_sample_image_bytes((30, 130, 40), (180, 140))
    p1.insert_image(fitz.Rect(50, 180, 230, 320), stream=img_bytes)

    # Simple bordered 2x3 table for PyMuPDF table detection
    x0, y0, col_w, row_h = 50, 380, 160, 28
    headers = ["Disease", "Crop", "Prevention"]
    rows = [["Late Blight", "Tomato", "Wider spacing & resistant seed"], ["Early Blight", "Tomato", "Crop rotation"]]
    all_rows = [headers] + rows
    for r_idx, row in enumerate(all_rows):
        for c_idx, cell in enumerate(row):
            rect = fitz.Rect(x0 + c_idx * col_w, y0 + r_idx * row_h, x0 + (c_idx + 1) * col_w, y0 + (r_idx + 1) * row_h)
            p1.draw_rect(rect, color=(0, 0, 0), width=0.8)
            p1.insert_text((rect.x0 + 6, rect.y0 + 18), cell, fontsize=9)

    # Page 2: Nearly empty scanned-like page with only a small vector drawing
    p2 = doc.new_page(width=612, height=792)
    for k in range(15):
        p2.draw_line((60 + k * 20, 100), (60 + k * 20, 260), color=(0.2, 0.5, 0.2), width=1.2)

    pdf_bytes = doc.tobytes()
    doc.close()
    path.write_bytes(pdf_bytes)
    return pdf_bytes


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    storage_dir = tmp_path / "storage"
    chroma_dir = tmp_path / "chroma_db"
    db_url = f"sqlite:///{(storage_dir / 'test_meta.db').as_posix()}"

    monkeypatch.setenv("STORAGE_DIR", str(storage_dir))
    monkeypatch.setenv("CHROMA_DB_DIR", str(chroma_dir))
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("TEXT_EMBEDDING_BACKEND", "local_fallback")
    monkeypatch.setenv("IMAGE_EMBEDDING_BACKEND", "local_fallback")
    monkeypatch.setenv("VECTOR_STORE_BACKEND", "local_numpy")
    monkeypatch.setenv("OCR_PROVIDER", "disabled")
    monkeypatch.setenv("VLM_PROVIDER", "disabled")
    monkeypatch.setenv("LLM_PROVIDER", "disabled")

    get_settings.cache_clear()
    get_pipeline.cache_clear()
    settings = get_settings()
    settings.ensure_directories()
    init_db(db_url)
    yield tmp_path, settings
    dispose_db()
    get_settings.cache_clear()
    get_pipeline.cache_clear()


def test_pdf_validation_rejects_non_pdf():
    with pytest.raises(ValueError, match="not a valid PDF"):
        validate_pdf_bytes(b"hello world", "fake.pdf", 5 * 1024 * 1024)


def test_multimodal_extraction_and_chunking(isolated_env):
    tmp_path, _settings = isolated_env
    pdf_bytes = _create_rich_test_pdf(tmp_path / "sample_tomato.pdf")
    stored = store_original_pdf(pdf_bytes, "sample_tomato.pdf", "doc-test-01", "tomato", "disease_management")
    assert stored.page_count == 2
    assert stored.storage_path.exists()

    pages = extract_text_from_pdf(stored.storage_path)
    assert len(pages) == 2
    assert "Phytophthora infestans" in pages[0].cleaned_text
    assert any("Figure 1" in c for c in pages[0].figure_captions)
    assert pages[0].has_sufficient_text is True
    assert pages[1].has_sufficient_text is False  # sparse page flagged for OCR

    page_texts = {p.page_number: p.cleaned_text for p in pages}
    page_captions = {p.page_number: p.figure_captions for p in pages}

    images, rendered = extract_images_from_pdf(
        stored.storage_path,
        "doc-test-01",
        stored.filename,
        "tomato",
        page_texts,
        page_captions,
        render_visual_pages=True,
        render_scanned_pages={2},
    )
    assert any(im.extraction_method == "embedded" for im in images)
    assert 2 in rendered
    assert Path(rendered[2]).exists()

    tables = extract_tables_from_pdf(stored.storage_path, "doc-test-01", "tomato", "Late Blight", page_texts)
    assert len(tables) >= 1
    assert "Late Blight" in tables[0].searchable_text

    ocr_res = OcrService("disabled").extract_text(rendered[2])
    assert ocr_res.used_ocr is False

    text_chunks = chunk_document_text(
        pages,
        document_id="doc-test-01",
        crop="tomato",
        disease="Late Blight",
        document_type="disease_management",
        source_filename=stored.filename,
        source_url="https://example.org/tomato",
        is_ethiopian_source=True,
        chunk_size=1000,
        chunk_overlap=150,
    )
    assert len(text_chunks) >= 1
    assert text_chunks[0].is_ethiopian_source is True
    assert text_chunks[0].page_number == 1

    tbl_chunks = build_table_chunks(
        tables,
        document_type="disease_management",
        source_filename=stored.filename,
        source_url="https://example.org/tomato",
        is_ethiopian_source=True,
    )
    assert len(tbl_chunks) == len(tables)

    img_chunks = build_image_caption_chunks(
        images,
        document_type="disease_management",
        source_filename=stored.filename,
        source_url="https://example.org/tomato",
        is_ethiopian_source=True,
    )
    assert len(img_chunks) >= 1


def test_embeddings_and_vector_store_separation(isolated_env):
    tmp_path, settings = isolated_env
    text_emb = TextEmbeddingService("local_fallback")
    img_emb = ImageEmbeddingService("local_fallback")
    assert text_emb.is_fallback is True
    assert img_emb.is_fallback is True
    assert text_emb.dimensions != img_emb.dimensions

    v_store = VectorStoreService(settings.chroma_db_dir, backend="local_numpy")
    v_store.upsert_text_vectors(
        ids=["c1", "c2"],
        embeddings=text_emb.embed_texts(["tomato late blight lesions", "maize fall armyworm whorl"]),
        documents=["tomato late blight lesions", "maize fall armyworm whorl"],
        metadatas=[
            {"document_id": "d1", "crop": "tomato", "disease": "Late Blight", "page_number": 1},
            {"document_id": "d2", "crop": "maize", "disease": "Fall Armyworm", "page_number": 3},
        ],
    )
    hits = v_store.search_text(text_emb.embed_query("late blight tomato"), top_k=2, crop="tomato")
    assert len(hits) == 1
    assert hits[0].id == "c1"

    img_file = tmp_path / "leaf.png"
    img_file.write_bytes(_make_sample_image_bytes((34, 139, 34)))
    v_store.upsert_image_vectors(
        ids=["im1"],
        embeddings=[img_emb.embed_image_path(img_file)],
        documents=["Tomato leaf sample"],
        metadatas=[{"document_id": "d1", "crop": "tomato", "page_number": 1, "image_path": str(img_file)}],
    )
    assert v_store.text_count() == 2
    assert v_store.image_count() == 1
    im_hits = v_store.search_images(img_emb.embed_image_path(img_file), top_k=1, crop="tomato")
    assert im_hits[0].id == "im1"

    v_store.delete_document("d1")
    assert v_store.text_count() == 1
    assert v_store.image_count() == 0

    cit = format_citation("EIAR Guide", 4, section="2.1", is_ethiopian_source=True)
    assert "Ethiopian Guidance" in cit and "p. 4" in cit


def test_fastapi_endpoints_end_to_end(isolated_env):
    tmp_path, _settings = isolated_env
    from app.main import create_app

    app = create_app()
    client = TestClient(app)

    # Health
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    # Upload PDF
    pdf_bytes = _create_rich_test_pdf(tmp_path / "eiar_tomato.pdf")
    upload = client.post(
        "/api/v1/documents/upload",
        files={"file": ("eiar_tomato.pdf", pdf_bytes, "application/pdf")},
        data={
            "title": "EIAR Tomato Late Blight Guide",
            "crop": "tomato",
            "document_type": "disease_management",
            "disease": "Late Blight",
            "author": "EIAR Research Team",
            "publication_year": "2024",
            "source_organization": "Ethiopian Institute of Agricultural Research (EIAR)",
            "keywords": '["tomato","late blight","ethiopia"]',
        },
    )
    assert upload.status_code == 201, upload.text
    doc = upload.json()
    doc_id = doc["id"]
    assert doc["is_ethiopian_source"] is True

    # Duplicate rejection
    dup = client.post(
        "/api/v1/documents/upload",
        files={"file": ("eiar_tomato.pdf", pdf_bytes, "application/pdf")},
        data={"title": "Duplicate", "crop": "tomato"},
    )
    assert dup.status_code == 409

    # Process synchronously
    proc = client.post(f"/api/v1/documents/{doc_id}/process", json={"run_sync": True})
    assert proc.status_code == 200, proc.text
    assert proc.json()["status"] == "INDEXED"
    assert proc.json()["progress_percent"] == 100

    # Status, list, assets, chunks
    assert client.get(f"/api/v1/documents/{doc_id}/status").status_code == 200
    docs_list = client.get("/api/v1/documents", params={"crop": "tomato"}).json()
    assert len(docs_list) == 1
    assets = client.get(f"/api/v1/documents/{doc_id}/assets").json()
    assert len(assets["images"]) >= 1
    assert len(assets["pages"]) == 2
    assert len(client.get(f"/api/v1/documents/{doc_id}/chunks").json()) >= 1

    # Text RAG query
    q_resp = client.post(
        "/api/v1/rag/query",
        json={"question": "What are the symptoms of late blight in tomatoes?", "crop": "tomato", "top_k": 3},
    )
    assert q_resp.status_code == 200
    q_data = q_resp.json()
    assert q_data["ethiopian_evidence_count"] >= 1
    assert len(q_data["retrieved_chunks"]) >= 1
    assert len(q_data["citations"]) >= 1

    # Image RAG query (both route names)
    sample_img = _make_sample_image_bytes((30, 130, 40))
    iq_resp = client.post(
        "/api/v1/rag/image-query",
        files={"image": ("leaf.png", sample_img, "image/png")},
        data={"crop": "tomato", "top_k": 2},
    )
    assert iq_resp.status_code == 200
    assert len(iq_resp.json()["retrieved_images"]) >= 1

    # Multimodal hybrid query
    mm_resp = client.post(
        "/api/v1/rag/multimodal-query",
        files={"image": ("leaf.png", sample_img, "image/png")},
        data={"question": "late blight symptoms on tomato", "crop": "tomato"},
    )
    assert mm_resp.status_code == 200
    assert mm_resp.json()["mode"] == "multimodal"

    # Search, taxonomy, dashboard & vectorstore stats
    assert client.post("/api/v1/search/text", json={"query": "late blight", "crop": "tomato"}).status_code == 200
    assert client.post("/api/v1/search/image", files={"image": ("leaf.png", sample_img, "image/png")}).status_code == 200
    assert client.get("/api/v1/crops").status_code == 200
    assert "Late Blight" in client.get("/api/v1/diseases").json()["diseases"]
    stats = client.get("/api/v1/dashboard/statistics").json()
    assert stats["total_indexed_documents"] == 1
    vs_stats = client.get("/api/v1/vectorstore/statistics").json()
    assert vs_stats["total_text_vectors"] >= 1
    assert vs_stats["total_image_vectors"] >= 1

    # Express compatibility route
    assert client.get("/protocols", params={"q": "late blight", "crop": "tomato"}).status_code == 200

    # Admin image label verification
    img_id = assets["images"][0]["id"]
    verify = client.patch(
        f"/api/v1/assets/images/{img_id}",
        json={"verified_disease_label": "Late Blight", "is_verified": True},
    )
    assert verify.status_code == 200
    assert verify.json()["is_verified"] is True

    # Delete cleanup
    deleted = client.delete(f"/api/v1/documents/{doc_id}")
    assert deleted.status_code == 200
    assert client.get(f"/api/v1/documents/{doc_id}").status_code == 404
    assert client.get("/api/v1/vectorstore/statistics").json()["total_text_vectors"] == 0


def test_real_repository_pdf_extraction():
    """Smoke-test real PyMuPDF multimodal extraction on one existing PDF from rag/data/."""
    real_pdf = Path(__file__).resolve().parents[3] / "rag" / "data" / "tomato" / "Vegetable-diseases-IDM-A-5.pdf"
    if not real_pdf.exists():
        pytest.skip("Sample repository PDF not present")
    pages = extract_text_from_pdf(real_pdf)
    assert len(pages) > 0
    non_empty_pages = [p for p in pages if p.cleaned_text.strip()]
    assert len(non_empty_pages) > 0
