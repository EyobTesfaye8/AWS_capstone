"""Ingestion hygiene, caption deduplication, reference tagging, and title/origin resolution tests."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest

from app.core.config import get_settings
from app.services.image_extractor import extract_images_from_pdf
from app.services.table_extractor import ExtractedTableAsset
from app.services.text_chunking import (
    build_image_caption_chunks,
    build_table_chunks,
    chunk_document_text,
    estimate_tokens,
)
from app.services.text_extractor import extract_text_from_pdf, resolve_document_title_and_origin


def _make_png(color: tuple[int, int, int] = (40, 140, 50), size: tuple[int, int] = (200, 160)) -> bytes:
    w, h = size
    buf = bytes(color * (w * h))
    return pymupdf.Pixmap(pymupdf.csRGB, w, h, buf, False).tobytes("png")


@pytest.fixture()
def temp_storage(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setenv("CHROMA_DB_DIR", str(tmp_path / "chroma"))
    get_settings.cache_clear()
    settings = get_settings()
    settings.ensure_directories()
    yield tmp_path
    get_settings.cache_clear()


def test_headers_footers_references_and_origin_resolution(temp_storage: Path):
    pdf_path = temp_storage / "OAJAR999.pdf"
    doc = pymupdf.open()

    for page_num in range(1, 4):
        p = doc.new_page(width=612, height=792)
        p.insert_text((40, 28), "Open Access Journal of Agricultural Research", fontsize=10)
        p.insert_text((40, 768), "Copyright© Test Author. All rights reserved.", fontsize=8)
        if page_num == 1:
            p.insert_text((40, 95), "Major Maize Diseases in Ethiopia and their Management", fontsize=15)
            p.insert_text(
                (40, 130),
                "Ethiopian Institute of Agricultural Research (EIAR) review on turcicum leaf blight.\n"
                "See Figure 1 for typical leaf symptoms.",
                fontsize=11,
            )
            # Top-margin uncaptioned logo (should be filtered out)
            p.insert_image(pymupdf.Rect(40, 5, 160, 55), stream=_make_png((20, 20, 200), (240, 100)))
        elif page_num == 2:
            p.insert_text((40, 100), "Turcicum Leaf Blight", fontsize=14)
            p.insert_text(
                (40, 135),
                "Exserohilum turcicum causes cigar-shaped necrotic lesions on maize leaves under cool humid conditions.",
                fontsize=11,
            )
            # Two side-by-side photos sharing one caption (should produce 1 deduplicated caption chunk)
            p.insert_image(pymupdf.Rect(60, 200, 240, 340), stream=_make_png((30, 140, 40), (180, 140)))
            p.insert_image(pymupdf.Rect(260, 200, 440, 340), stream=_make_png((120, 90, 40), (180, 140)))
            p.insert_text((140, 358), "Figure 1: Symptoms of turcicum leaf blight maize disease.", fontsize=10)
        else:
            p.insert_text((40, 100), "References", fontsize=14)
            p.insert_text((40, 135), "1. Gidi M (2023) Major maize diseases in Ethiopia. J Agri Res 8: 1-10.", fontsize=10)
            # Reference-page uncaptioned graphic (should be filtered out)
            p.insert_image(pymupdf.Rect(60, 300, 260, 380), stream=_make_png((200, 200, 200), (200, 80)))

    doc.set_metadata({"title": "Gidi M. Major Maize Diseases in Ethiopia and their Management"})
    doc.save(str(pdf_path))
    doc.close()

    pages = extract_text_from_pdf(pdf_path)
    assert len(pages) == 3
    assert pages[2].is_reference_page is True
    assert all("Open Access Journal" not in s for p in pages for s in p.sections)

    resolved_title, is_eth = resolve_document_title_and_origin(
        form_title="OAJAR999",
        pdf_metadata={"title": "Gidi M. Major Maize Diseases in Ethiopia and their Management"},
        pages=pages,
        author="Unknown Author",
        source_organization="Unknown Institution",
        source_url=None,
        description="",
        keywords=[],
        filename="OAJAR999.pdf",
    )
    assert "Ethiopia" in resolved_title
    assert is_eth is True

    images, _rendered = extract_images_from_pdf(
        pdf_path,
        "doc-test-hyg",
        "OAJAR999.pdf",
        "maize",
        {p.page_number: p.cleaned_text for p in pages},
        {p.page_number: p.figure_captions for p in pages},
        reference_pages={p.page_number for p in pages if p.is_reference_page},
    )
    # Only the 2 real leaf photos on page 2 should survive (logo on p1 & ref graphic on p3 dropped)
    assert len(images) == 2
    assert all(im.page_number == 2 for im in images)
    assert all(im.figure_number == "Figure 1" for im in images)

    text_chunks = chunk_document_text(
        pages,
        document_id="doc-test-hyg",
        crop="maize",
        disease=None,
        document_type="disease_management",
        source_filename="OAJAR999.pdf",
        source_url=None,
        is_ethiopian_source=True,
        extracted_images=images,
    )
    ref_chunks = [c for c in text_chunks if c.is_reference]
    body_chunks = [c for c in text_chunks if not c.is_reference]
    assert len(ref_chunks) >= 1
    assert any(c.section_title == "Turcicum Leaf Blight" for c in body_chunks)
    assert any("turcicum leaf blight" in c.diseases for c in body_chunks)
    assert any(c.linked_asset_id == images[0].image_id for c in body_chunks)

    cap_chunks = build_image_caption_chunks(
        images,
        document_type="disease_management",
        source_filename="OAJAR999.pdf",
        source_url=None,
        is_ethiopian_source=True,
    )
    # Two sub-images sharing identical caption must deduplicate to ONE caption chunk
    assert len(cap_chunks) == 1


def test_large_table_splitting_preserves_headers():
    rows = [[f"Variety_{i}", f"Trial_{i}", "Resistant to turcicum leaf blight"] for i in range(45)]
    searchable = "\n".join(
        ["Table 1: Maize Trials", "Columns: Variety | Location | Resistance"]
        + [f"Row {i + 1}: Variety: {r[0]}; Location: {r[1]}; Resistance: {r[2]}" for i, r in enumerate(rows)]
    )
    tbl = ExtractedTableAsset(
        table_id="doc1_p2_tbl1",
        document_id="doc1",
        page_number=2,
        title="Table 1: Maize Trials",
        headers=["Variety", "Location", "Resistance"],
        rows=rows,
        searchable_text=searchable,
        json_path="dummy.json",
        crop="maize",
        disease=None,
    )
    chunks = build_table_chunks(
        [tbl],
        document_type="agricultural_research",
        source_filename="trials.pdf",
        source_url=None,
        is_ethiopian_source=True,
        max_table_chars=700,
    )
    assert len(chunks) >= 3
    assert all("Columns: Variety | Location | Resistance" in c.text for c in chunks)
    assert estimate_tokens(chunks[0].text) > len(chunks[0].text.split())
