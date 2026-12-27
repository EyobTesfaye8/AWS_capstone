"""Hybrid retrieval, Unicode/Amharic embeddings, crop-mismatch guard, figure pairing, and safety guardrail tests."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.api.dependencies import get_pipeline
from app.core.config import get_settings
from app.database.session import dispose_db, init_db
from app.schemas.rag_response import RetrievedChunk
from app.services.guardrails import apply_dosage_guard, validate_evidence, verify_citations
from app.services.query_understanding import analyze_query
from app.services.text_embedding import TextEmbeddingService


def _make_maize_manual_pdf(path: Path) -> bytes:
    doc = pymupdf.open()
    p1 = doc.new_page(width=612, height=792)
    p1.insert_text((50, 80), "Technical Manual for Maize Diseases in Ethiopia", fontsize=16)
    p1.insert_text((50, 120), "Ethiopian Institute of Agricultural Research (EIAR) guidance.", fontsize=11)
    # Page 1 uncaptioned cover graphic (must NEVER be returned as evidence for page 2/3 text!)
    cover_bytes = pymupdf.Pixmap(pymupdf.csRGB, 200, 160, bytes((10, 80, 160) * 200 * 160), False).tobytes("png")
    p1.insert_image(pymupdf.Rect(50, 160, 250, 320), stream=cover_bytes)

    p2 = doc.new_page(width=612, height=792)
    p2.insert_text((50, 80), "Turcicum Leaf Blight", fontsize=14)
    p2.insert_text(
        (50, 115),
        "Turcicum leaf blight (TLB), caused by Exserohilum turcicum, creates long elliptical gray-green lesions. "
        "Management relies on resistant cultivars, crop rotation, and timely residue burial.",
        fontsize=11,
    )

    p3 = doc.new_page(width=612, height=792)
    p3.insert_text((50, 80), "References", fontsize=14)
    p3.insert_text((50, 115), "1. Exserohilum turcicum resistant maize lines in Ethiopia, 2022.", fontsize=10)

    data = doc.tobytes()
    doc.close()
    path.write_bytes(data)
    return data


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    storage_dir = tmp_path / "storage"
    chroma_dir = tmp_path / "chroma_db"
    db_url = f"sqlite:///{(storage_dir / 'test_ret.db').as_posix()}"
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

    get_settings.cache_clear()
    get_pipeline.cache_clear()
    settings = get_settings()
    settings.ensure_directories()
    init_db(db_url)
    yield tmp_path
    dispose_db()
    get_settings.cache_clear()
    get_pipeline.cache_clear()


def test_amharic_unicode_embedding_and_spelling_normalization():
    emb = TextEmbeddingService("local_fallback")
    am_vec = np.asarray(emb.embed_query("የበቆሎ ዝገት በሽታ ምልክቶች ምንድን ናቸው?"), dtype=np.float32)
    assert float(np.linalg.norm(am_vec)) > 0.99

    # Stopword-only query must produce empty/zero vector (stops stopword inflation!)
    sw_vec = np.asarray(emb.embed_query("what are the methods and of the"), dtype=np.float32)
    assert float(np.linalg.norm(sw_vec)) == 0.0

    # US/UK spelling + stemming parity
    v_gray = np.asarray(emb.embed_query("gray leaf spot symptoms"), dtype=np.float32)
    v_grey = np.asarray(emb.embed_query("grey leaf spot symptom"), dtype=np.float32)
    assert float(np.dot(v_gray, v_grey)) > 0.99


def test_crop_mismatch_no_p1_fallback_and_hybrid_scientific_search(isolated_env: Path):
    from app.main import create_app

    app = create_app()
    client = TestClient(app)

    pdf_bytes = _make_maize_manual_pdf(isolated_env / "maize_manual.pdf")
    up = client.post(
        "/api/v1/documents/upload",
        files={"file": ("maize_manual.pdf", pdf_bytes, "application/pdf")},
        data={"title": "Technical Manual for Maize Diseases in Ethiopia", "crop": "maize"},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]
    assert client.post(f"/api/v1/documents/{doc_id}/process", json={"run_sync": True}).status_code == 200

    # Phase 8 regression: "late blight" + crop="maize" must trigger explicit crop mismatch, NOT return MLN/TLB + p.1 image
    mm = client.post(
        "/api/v1/rag/query",
        json={"question": "What are the symptoms and management methods of late blight?", "crop": "maize", "top_k": 1},
    )
    assert mm.status_code == 200
    data = mm.json()
    assert data["crop_compatible"] is False
    assert data["support_status"] == "crop_mismatch"
    assert data["evidence_sufficient"] is False
    assert data["retrieved_chunks"] == []
    assert data["retrieved_images"] == []
    assert data["citations"] == []

    # Scientific name & abbreviation must hit page 2 (NOT page 3 References!) and MUST NOT attach p.1 cover image
    sci = client.post(
        "/api/v1/rag/query",
        json={"question": "How to manage Exserohilum turcicum?", "crop": "maize", "top_k": 3},
    )
    assert sci.status_code == 200
    sci_data = sci.json()
    assert sci_data["lexical_hits_count"] >= 1
    assert sci_data["retrieved_chunks"][0]["page_number"] == 2
    assert sci_data["retrieved_images"] == []  # NO p.1 cover image fallback!


def test_dosage_guard_citation_validator_and_evidence_signals():
    qa = analyze_query("What are the symptoms and management of late blight?", crop_filter="maize")
    assert qa.crop_mismatch is True

    chunk = RetrievedChunk(
        chunk_id="c1",
        document_id="d1",
        document_title="Test",
        crop="tomato",
        document_type="disease_management",
        page_number=1,
        score=0.20,
        content="General tomato spacing recommendations.",
    )
    val = validate_evidence(qa, [chunk], min_confidence_score=0.35)
    assert val.evidence_sufficient is False
    assert val.support_status == "crop_mismatch"

    guarded, warnings = apply_dosage_guard(
        "Spray fungicide at 2.5 ml/L every 7 days. [1] [99]",
        "Use resistant cultivars and crop rotation.",
    )
    assert len(warnings) >= 1
    assert "Safety Warning (Dosage Guard)" in guarded

    cit_warnings = verify_citations("See [1] and [99] for details.", [chunk], [])
    assert len(cit_warnings) == 1
    assert "99" in cit_warnings[0]
