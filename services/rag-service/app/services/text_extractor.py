from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Tuple

try:
    import pymupdf as fitz  # PyMuPDF modern API (avoids fitz deprecation warning)
except ImportError:
    import fitz

from app.core.config import detect_ethiopian_source, get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

CAPTION_PATTERN = re.compile(
    r"^\s*(?:Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*|Photo\s*\d+)\s*[:.\-–—]?\s*(.+)$",
    re.IGNORECASE,
)
IMAGE_REF_PATTERN = re.compile(r"\b(?:Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Table\s*\d+(?:\.\d+)*)", re.IGNORECASE)
LIST_PATTERN = re.compile(r"^\s*(?:[-•*]|\d+[.)]|[a-z][.)])\s+", re.IGNORECASE)
REFERENCES_HEADING_RE = re.compile(
    r"^\s*(?:\d+(?:\.\d+)*\.?\s*)?(?:references|bibliography|literature\s+cited|works\s+cited|cited\s+literature)\s*$",
    re.IGNORECASE,
)
COPYRIGHT_BOILERPLATE_RE = re.compile(r"(?:copyright\s*©|all\s+rights\s+reserved|issn\s*:|doi\s*:\s*10\.)", re.IGNORECASE)
FILENAME_LIKE_TITLE_RE = re.compile(r"^[A-Za-z0-9._-]{4,}$")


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
    is_reference_page: bool = False
    extraction_backend: str = "pymupdf"


def clean_text(raw: str) -> str:
    """Normalize ligatures, hyphenated line breaks, and repeated whitespace."""
    if not raw:
        return ""
    text = raw.replace("\u00a0", " ").replace("\ufb01", "fi").replace("\ufb02", "fl")
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _normalize_margin_line(line: str) -> str:
    """Normalize page numbers & punctuation so running headers/footers match across pages."""
    s = re.sub(r"\b\d+\b", "#", line.strip().lower())
    s = re.sub(r"\s+", " ", s)
    return s


def _looks_like_journal_banner(text: str) -> bool:
    low = text.lower().strip()
    if COPYRIGHT_BOILERPLATE_RE.search(low):
        return True
    if any(k in low for k in ("open access journal", "medwin publishers", "committed to create value", "received date:", "published date:", "volume ", "issue ")):
        return True
    if re.fullmatch(r"\d{1,4}", low):
        return True
    return False


def _detect_heading_by_font(block: dict, median_font_size: float) -> Optional[str]:
    """Identify likely body section headings using font size and bold flags, skipping banners & captions."""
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
            if flags & 16:
                is_bold = True

    combined = re.sub(r"\s+", " ", " ".join(spans_text)).strip()
    if not combined or len(combined) > 140 or len(combined) < 3:
        return None
    if _looks_like_journal_banner(combined) or CAPTION_PATTERN.match(combined):
        return None
    if combined.endswith(".") and len(combined.split()) > 6:
        return None
    if max_size >= median_font_size + 1.5 or (is_bold and len(combined.split()) <= 10):
        return combined
    return None


def _sort_blocks_reading_order(blocks: list, page_width: float, page_height: float) -> Tuple[list, list, list]:
    """
    Separate header/footer margin bands and sort body blocks in column-aware reading order
    (fixes InDesign PDFs that store footers right after headers before body columns).
    Returns (header_blocks, body_blocks, footer_blocks).
    """
    text_blocks = [b for b in blocks if len(b) >= 7 and b[6] == 0 and (b[4] or "").strip()]
    header_y = min(56.0, page_height * 0.07)
    footer_y = max(page_height - 56.0, page_height * 0.92)

    headers: list = []
    footers: list = []
    body: list = []
    for b in text_blocks:
        y0, y1 = float(b[1]), float(b[3])
        if y1 <= header_y:
            headers.append(b)
        elif y0 >= footer_y:
            footers.append(b)
        else:
            body.append(b)

    # Detect 2-column layout: presence of narrow blocks strictly on left & right halves
    mid = page_width * 0.5
    left_col = [b for b in body if float(b[2]) <= mid + 24.0]
    right_col = [b for b in body if float(b[0]) >= mid - 24.0]
    full_width = [b for b in body if b not in left_col and b not in right_col]

    if len(left_col) >= 2 and len(right_col) >= 2:
        # Sort top full-width blocks first, then left col, then right col, then lower full-width
        left_col.sort(key=lambda b: (round(float(b[1]), 1), float(b[0])))
        right_col.sort(key=lambda b: (round(float(b[1]), 1), float(b[0])))
        col_top_y = min(float(left_col[0][1]), float(right_col[0][1]))
        top_span = sorted([b for b in full_width if float(b[1]) < col_top_y], key=lambda b: float(b[1]))
        bottom_span = sorted([b for b in full_width if float(b[1]) >= col_top_y], key=lambda b: float(b[1]))
        ordered_body = top_span + left_col + right_col + bottom_span
    else:
        ordered_body = sorted(body, key=lambda b: (round(float(b[1]), 1), float(b[0])))

    return headers, ordered_body, footers


def _collect_multiline_captions(cleaned: str) -> List[str]:
    """Capture figure captions including a single continuation line when wrapped."""
    lines = cleaned.splitlines()
    captions: List[str] = []
    i = 0
    while i < len(lines):
        stripped = lines[i].strip()
        if CAPTION_PATTERN.match(stripped):
            cap = stripped
            if (
                i + 1 < len(lines)
                and lines[i + 1].strip()
                and not cap.rstrip().endswith(".")
                and len(lines[i + 1].strip()) < 90
                and not CAPTION_PATTERN.match(lines[i + 1].strip())
            ):
                cap = f"{cap} {lines[i + 1].strip()}"
                i += 1
            captions.append(cap)
        i += 1
    return captions[:25]


def _try_docling_extract(pdf_path: Path) -> Optional[List[ExtractedPageText]]:
    """
    Optional Docling layout extraction when USE_DOCLING=true and docling is installed.
    Preserves per-page numbers via provenance items instead of collapsing the PDF to page 1.
    """
    try:
        from docling.document_converter import DocumentConverter  # type: ignore[import-not-found]
    except ImportError:
        logger.info("Docling not installed; using PyMuPDF extractor.")
        return None

    try:
        converter = DocumentConverter()
        result = converter.convert(str(pdf_path))
        doc = result.document
        by_page: dict[int, List[str]] = {}
        headings_by_page: dict[int, List[str]] = {}
        captions_by_page: dict[int, List[str]] = {}

        if hasattr(doc, "iterate_items"):
            for item, _level in doc.iterate_items():
                text_val = getattr(item, "text", None)
                if not text_val or not str(text_val).strip():
                    continue
                prov = getattr(item, "prov", None) or []
                page_no = int(getattr(prov[0], "page_no", 1)) if prov else 1
                label = str(getattr(item, "label", "")).lower()
                cleaned_val = str(text_val).strip()
                if "header" in label or "footer" in label:
                    continue
                by_page.setdefault(page_no, []).append(cleaned_val)
                if "section_header" in label or "title" in label:
                    headings_by_page.setdefault(page_no, []).append(cleaned_val)
                elif "caption" in label or CAPTION_PATTERN.match(cleaned_val):
                    captions_by_page.setdefault(page_no, []).append(cleaned_val)

        if not by_page:
            return None

        settings = get_settings()
        pages: List[ExtractedPageText] = []
        in_refs = False
        for page_num in sorted(by_page):
            raw = "\n\n".join(by_page[page_num])
            cleaned = clean_text(raw)
            heads = headings_by_page.get(page_num, [])
            if any(REFERENCES_HEADING_RE.match(h) for h in heads):
                in_refs = True
            pages.append(
                ExtractedPageText(
                    page_number=page_num,
                    raw_text=raw,
                    cleaned_text=cleaned,
                    sections=heads[:20],
                    paragraphs=[p.strip() for p in re.split(r"\n\s*\n", cleaned) if len(p.strip()) >= 20],
                    figure_captions=captions_by_page.get(page_num, [])[:25],
                    image_references=sorted(set(IMAGE_REF_PATTERN.findall(cleaned)))[:30],
                    has_sufficient_text=len(cleaned) >= settings.ocr_min_chars_threshold,
                    is_reference_page=in_refs and not any(
                        not REFERENCES_HEADING_RE.match(h) for h in heads[:1]
                    ),
                    extraction_backend="docling",
                )
            )
        return pages
    except Exception as exc:
        logger.warning("Docling extraction failed for %s (%s); falling back to PyMuPDF.", pdf_path, exc)
        return None


def extract_text_from_pdf(pdf_path: Path | str) -> List[ExtractedPageText]:
    """
    Extract column-ordered text, cleaned of repeating running headers/footers,
    with real body headings, multi-line captions, references tagging, and page provenance.
    """
    settings = get_settings()
    path = Path(pdf_path)

    if settings.use_docling:
        docling_pages = _try_docling_extract(path)
        if docling_pages:
            return docling_pages

    doc = fitz.open(str(path))
    try:
        # First pass: collect margin lines across pages to detect repeating running headers/footers
        margin_counts: Counter[str] = Counter()
        per_page_blocks: List[Tuple[list, list, list, dict]] = []
        for page_index in range(doc.page_count):
            page = doc[page_index]
            raw_blocks = page.get_text("blocks") or []
            headers, body, footers = _sort_blocks_reading_order(raw_blocks, page.rect.width, page.rect.height)
            seen_on_page: set[str] = set()
            for mb in headers + footers:
                for line in (mb[4] or "").splitlines():
                    norm = _normalize_margin_line(line)
                    if norm and len(norm) >= 3 and norm not in seen_on_page:
                        seen_on_page.add(norm)
                        margin_counts[norm] += 1
            text_dict = {}
            try:
                text_dict = page.get_text("dict") or {}
            except Exception:
                pass
            per_page_blocks.append((headers, body, footers, text_dict))

        repeat_threshold = max(2, int(doc.page_count * 0.4)) if doc.page_count >= 3 else 2
        repeating_margins = {k for k, cnt in margin_counts.items() if cnt >= repeat_threshold}

        pages: List[ExtractedPageText] = []
        in_references = False

        for page_index, (headers, body, footers, text_dict) in enumerate(per_page_blocks):
            page_num = page_index + 1
            page = doc[page_index]
            page_h = float(page.rect.height)
            header_y = min(56.0, page_h * 0.07)
            footer_y = max(page_h - 56.0, page_h * 0.92)

            # Filter repeating margins & copyright lines from body text
            kept_chunks: List[str] = []
            # On page 1 keep non-repeating header text (journal title / paper title may sit near top)
            ordered_for_text = (headers + body) if page_num == 1 else body
            for b in ordered_for_text:
                cleaned_lines: List[str] = []
                for line in (b[4] or "").splitlines():
                    stripped = line.strip()
                    if not stripped:
                        continue
                    if _normalize_margin_line(stripped) in repeating_margins:
                        continue
                    if COPYRIGHT_BOILERPLATE_RE.search(stripped) and page_num > 1:
                        continue
                    cleaned_lines.append(stripped)
                if cleaned_lines:
                    kept_chunks.append("\n".join(cleaned_lines))

            raw_text = "\n\n".join(kept_chunks)
            cleaned = clean_text(raw_text)

            # Extract body headings using font size/bold (skipping margin bands & banners)
            sections: List[str] = []
            try:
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
                    bbox = block.get("bbox", (0, 0, 0, 0))
                    if page_num > 1 and (float(bbox[3]) <= header_y or float(bbox[1]) >= footer_y):
                        continue
                    heading = _detect_heading_by_font(block, median_size)
                    if heading and heading not in sections and _normalize_margin_line(heading) not in repeating_margins:
                        sections.append(heading)
            except Exception:
                pass

            # Also recognize plain-text References heading even if font isn't larger
            has_ref_heading_here = any(REFERENCES_HEADING_RE.match(s) for s in sections) or any(
                REFERENCES_HEADING_RE.match(ln.strip()) for ln in cleaned.splitlines()
            )
            page_is_ref_only = in_references and not has_ref_heading_here
            if has_ref_heading_here:
                in_references = True
                # Mark page as reference-only if References heading appears very near the top
                non_empty = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
                if non_empty and REFERENCES_HEADING_RE.match(non_empty[0]):
                    page_is_ref_only = True

            figure_captions = _collect_multiline_captions(cleaned)
            image_refs = sorted(set(IMAGE_REF_PATTERN.findall(cleaned)))
            lists = [ln.strip() for ln in cleaned.splitlines() if LIST_PATTERN.match(ln.strip())]
            paragraphs = [p.strip() for p in re.split(r"\n\s*\n", cleaned) if len(p.strip()) >= 20]

            pages.append(
                ExtractedPageText(
                    page_number=page_num,
                    raw_text=raw_text,
                    cleaned_text=cleaned,
                    sections=sections[:20],
                    paragraphs=paragraphs,
                    lists=lists[:50],
                    figure_captions=figure_captions,
                    image_references=image_refs[:30],
                    has_sufficient_text=len(cleaned) >= settings.ocr_min_chars_threshold,
                    is_reference_page=page_is_ref_only,
                    extraction_backend="pymupdf",
                )
            )
    finally:
        doc.close()

    return pages


def resolve_document_title_and_origin(
    *,
    form_title: str,
    pdf_metadata: dict[str, str],
    pages: List[ExtractedPageText],
    author: str,
    source_organization: str,
    source_url: Optional[str],
    description: str,
    keywords: List[str],
    filename: str,
) -> Tuple[str, bool]:
    """
    Resolve a clean human-readable document title (avoiding raw filenames like 'OAJAR16000305'
    when embedded PDF metadata or page-1 headings hold the real title) and detect Ethiopian
    agricultural origin from both metadata and the opening pages of extracted text.
    """
    cleaned_form = (form_title or "").strip()
    meta_title = (pdf_metadata.get("title") or "").strip()
    stem_norm = Path(filename).stem.replace("_", " ").replace("-", " ").strip().lower()

    is_filename_like = (
        not cleaned_form
        or cleaned_form.lower() == stem_norm
        or (FILENAME_LIKE_TITLE_RE.match(cleaned_form) and " " not in cleaned_form)
    )

    resolved_title = cleaned_form
    if is_filename_like:
        if meta_title and len(meta_title) >= 4:
            resolved_title = meta_title
        elif pages and pages[0].sections:
            # Pick longest plausible body title heading from page 1
            candidates = [s for s in pages[0].sections if not _looks_like_journal_banner(s) and len(s) >= 12]
            if candidates:
                resolved_title = max(candidates, key=len)
        if not resolved_title:
            resolved_title = Path(filename).stem.replace("_", " ").replace("-", " ").strip()

    opening_text = "\n".join(p.cleaned_text[:2500] for p in pages[:2])
    is_eth = detect_ethiopian_source(
        resolved_title,
        meta_title,
        author,
        pdf_metadata.get("author"),
        source_organization,
        source_url,
        description,
        " ".join(keywords),
        opening_text,
    )
    return resolved_title, is_eth
