from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import fitz

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

CAPTION_PATTERN = re.compile(
    r"^\s*(?:Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*|Photo\s*\d+)\s*[:.\-–—]?\s*(.+)$",
    re.IGNORECASE,
)
IMAGE_REF_PATTERN = re.compile(r"\b(?:Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Table\s*\d+(?:\.\d+)*)", re.IGNORECASE)
LIST_PATTERN = re.compile(r"^\s*(?:[-•*]|\d+[.)]|[a-z][.)])\s+", re.IGNORECASE)


@dataclass
class ExtractedPageText:
    page_number: int
    raw_text: str
    cleaned_text: str
    sections: List[str] = field(default_factory=list)
    paragraphs: List[str] = field(default_factory=list)
    lists: List[str] = field(default_factory=list)
    figure_captions: List[str] = field(default_factory=list)
    image_references: List[str] = field(default_factory=list)
    has_sufficient_text: bool = True
    extraction_backend: str = "pymupdf"


def clean_text(raw: str) -> str:
    """Normalize ligatures, hyphenated line breaks, and repeated whitespace."""
    if not raw:
        return ""
    text = raw.replace("\u00a0", " ").replace("\ufb01", "fi").replace("\ufb02", "fl")
    # Rejoin words broken across lines with trailing hyphen
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    # Collapse excessive blank lines while keeping paragraph breaks
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _detect_heading_by_font(block: dict, median_font_size: float) -> Optional[str]:
    """Identify likely section headings using font size and bold flags from PyMuPDF spans."""
    if block.get("type") != 0:
        return None
    spans_text: List[str] = []
    max_size = 0.0
    is_bold = False
    for line in block.get("lines", []):
        for span in line.get("spans", []):
            txt = span.get("text", "").strip()
            if not txt:
                continue
            spans_text.append(txt)
            max_size = max(max_size, float(span.get("size", 0.0)))
            flags = int(span.get("flags", 0))
            if flags & 16:  # bold bit
                is_bold = True

    combined = " ".join(spans_text).strip()
    if not combined or len(combined) > 160 or len(combined) < 3:
        return None
    if max_size >= median_font_size + 1.5 or (is_bold and len(combined.split()) <= 12):
        return combined
    return None


def _try_docling_extract(pdf_path: Path) -> Optional[List[ExtractedPageText]]:
    """Optional Docling layout extraction when USE_DOCLING=true and docling is installed."""
    try:
        from docling.document_converter import DocumentConverter  # type: ignore[import-not-found]
    except ImportError:
        logger.info("Docling not installed; using PyMuPDF extractor.")
        return None

    try:
        converter = DocumentConverter()
        result = converter.convert(str(pdf_path))
        markdown = result.document.export_to_markdown()
        if not markdown.strip():
            return None
        cleaned = clean_text(markdown)
        return [
            ExtractedPageText(
                page_number=1,
                raw_text=markdown,
                cleaned_text=cleaned,
                paragraphs=[p.strip() for p in cleaned.split("\n\n") if p.strip()],
                has_sufficient_text=len(cleaned) >= get_settings().ocr_min_chars_threshold,
                extraction_backend="docling",
            )
        ]
    except Exception as exc:
        logger.warning("Docling extraction failed for %s (%s); falling back to PyMuPDF.", pdf_path, exc)
        return None


def extract_text_from_pdf(pdf_path: Path | str) -> List[ExtractedPageText]:
    """Extract structured text, headings, lists, figure captions, and references per page."""
    settings = get_settings()
    path = Path(pdf_path)

    if settings.use_docling:
        docling_pages = _try_docling_extract(path)
        if docling_pages:
            return docling_pages

    pages: List[ExtractedPageText] = []
    doc = fitz.open(str(path))
    try:
        for page_index in range(doc.page_count):
            page = doc[page_index]
            page_num = page_index + 1
            raw_text = page.get_text("text") or ""
            cleaned = clean_text(raw_text)

            sections: List[str] = []
            paragraphs: List[str] = []
            lists: List[str] = []
            figure_captions: List[str] = []
            image_refs = sorted(set(IMAGE_REF_PATTERN.findall(cleaned)))

            try:
                text_dict = page.get_text("dict")
                font_sizes = [
                    float(span.get("size", 0.0))
                    for block in text_dict.get("blocks", [])
                    if block.get("type") == 0
                    for line in block.get("lines", [])
                    for span in line.get("spans", [])
                    if span.get("text", "").strip()
                ]
                font_sizes.sort()
                median_size = font_sizes[len(font_sizes) // 2] if font_sizes else 11.0

                for block in text_dict.get("blocks", []):
                    heading = _detect_heading_by_font(block, median_size)
                    if heading and heading not in sections:
                        sections.append(heading)
            except Exception:
                pass

            for line in cleaned.splitlines():
                stripped = line.strip()
                if not stripped:
                    continue
                if CAPTION_PATTERN.match(stripped):
                    figure_captions.append(stripped)
                elif LIST_PATTERN.match(stripped):
                    lists.append(stripped)

            for para in re.split(r"\n\s*\n", cleaned):
                p = para.strip()
                if len(p) >= 20:
                    paragraphs.append(p)

            pages.append(
                ExtractedPageText(
                    page_number=page_num,
                    raw_text=raw_text,
                    cleaned_text=cleaned,
                    sections=sections[:20],
                    paragraphs=paragraphs,
                    lists=lists[:50],
                    figure_captions=figure_captions[:25],
                    image_references=image_refs[:30],
                    has_sufficient_text=len(cleaned) >= settings.ocr_min_chars_threshold,
                    extraction_backend="pymupdf",
                )
            )
    finally:
        doc.close()

    return pages
