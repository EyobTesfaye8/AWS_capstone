from __future__ import annotations

from typing import Optional

from app.schemas.rag_response import RetrievedChunk, RetrievedImage


def format_citation(
    document_title: str,
    page_number: int,
    *,
    section: str = "",
    is_ethiopian_source: bool = False,
    is_ocr: bool = False,
    source_url: Optional[str] = None,
) -> str:
    region_tag = "Ethiopian Guidance" if is_ethiopian_source else "International Research"
    ocr_tag = ", OCR" if is_ocr else ""
    sec_part = f" — {section}" if section else ""
    url_part = f" ({source_url})" if source_url else ""
    return f"[{region_tag}{ocr_tag}] {document_title}{sec_part}, p. {page_number}{url_part}"


def format_citations_list(chunks: list[RetrievedChunk], images: list[RetrievedImage]) -> list[str]:
    seen: set[str] = set()
    citations: list[str] = []
    for c in chunks:
        line = format_citation(
            c.document_title,
            c.page_number,
            section=c.section,
            is_ethiopian_source=c.is_ethiopian_source,
            is_ocr=c.is_ocr,
            source_url=c.source_url,
        )
        if line not in seen:
            seen.add(line)
            citations.append(line)
    for img in images:
        line = f"[Figure] {img.document_title}, p. {img.page_number} ({img.image_id})"
        if line not in seen:
            seen.add(line)
            citations.append(line)
    return citations
