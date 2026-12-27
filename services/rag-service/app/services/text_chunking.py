from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.core.config import get_settings, normalize_crop
from app.services.image_extractor import ExtractedImageAsset
from app.services.query_understanding import detect_diseases_in_text
from app.services.table_extractor import ExtractedTableAsset
from app.services.text_extractor import (
    CAPTION_PATTERN,
    REFERENCES_HEADING_RE,
    ExtractedPageText,
    _looks_like_journal_banner,
)

FIG_REF_RE = re.compile(r"\b(Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*)", re.IGNORECASE)
HEADING_HINT_RE = re.compile(r"^[A-Z][A-Za-z0-9 ,\-()/:]{2,70}$")


@dataclass
class MultimodalChunk:
    chunk_id: str
    document_id: str
    modality: str  # text | table | image_caption
    text: str
    crop: str
    disease: Optional[str]
    document_type: str
    page_number: int
    section_title: str
    source_filename: str
    source_url: Optional[str]
    is_ocr: bool
    is_ethiopian_source: bool
    linked_asset_id: Optional[str] = None
    parent_chunk_id: Optional[str] = None
    is_reference: bool = False
    diseases: List[str] = field(default_factory=list)
    token_count: int = 0


def estimate_tokens(text: str) -> int:
    """Estimate subword token count accurately (~3.8 chars/token for scientific agricultural text)."""
    if not text:
        return 0
    return max(1, int(round(len(text) / 3.8)))


def _canonical_fig_key(raw: str) -> str:
    m = re.search(r"(\d+(?:\.\d+)*)", raw or "")
    return f"fig{m.group(1)}" if m else ""


def _build_figure_lookup(images: Optional[List[ExtractedImageAsset]]) -> Dict[str, str]:
    mapping: Dict[str, str] = {}
    for im in images or []:
        if im.figure_number:
            key = _canonical_fig_key(im.figure_number)
            if key and key not in mapping:
                mapping[key] = im.image_id
    return mapping


def _find_linked_image_id(segment: str, fig_lookup: Dict[str, str]) -> Optional[str]:
    if not fig_lookup:
        return None
    for match in FIG_REF_RE.findall(segment):
        key = _canonical_fig_key(match)
        if key in fig_lookup:
            return fig_lookup[key]
    return None


def _split_body_and_references(body: str) -> tuple[str, str]:
    """Split a transition page (e.g., Conclusions followed by References) into body vs reference text."""
    lines = body.splitlines()
    for idx, line in enumerate(lines):
        if REFERENCES_HEADING_RE.match(line.strip()):
            return "\n".join(lines[:idx]).strip(), "\n".join(lines[idx:]).strip()
    return body, ""


def chunk_document_text(
    pages: List[ExtractedPageText],
    *,
    document_id: str,
    crop: str,
    disease: Optional[str],
    document_type: str,
    source_filename: str,
    source_url: Optional[str],
    is_ethiopian_source: bool,
    ocr_pages: Optional[dict[int, str]] = None,
    extracted_images: Optional[List[ExtractedImageAsset]] = None,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> List[MultimodalChunk]:
    """
    Section-aware recursive chunker with:
      - real body heading propagation (no journal banners)
      - reference/bibliography tagging (is_reference=True)
      - parent_chunk_id grouping for context expansion
      - partial digital + OCR merging
      - multi-disease per-chunk tagging
      - inline Figure N -> linked_asset_id association
      - cross-page sentence tail carry-over
    """
    settings = get_settings()
    size = chunk_size or settings.chunk_size
    overlap = chunk_overlap if chunk_overlap is not None else settings.chunk_overlap
    norm_crop = normalize_crop(crop)

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=size,
        chunk_overlap=overlap,
        separators=["\n\n", ". ", "\n", "; ", " ", ""],
    )

    fig_lookup = _build_figure_lookup(extracted_images)
    chunks: List[MultimodalChunk] = []
    ocr_map = ocr_pages or {}
    current_section = "General"
    in_references = False
    carry_tail = ""

    def _emit_segments(
        raw_body: str,
        page_num: int,
        sec_title: str,
        is_ocr: bool,
        is_ref: bool,
        prefix: str,
    ) -> None:
        if not raw_body.strip():
            return
        sec_slug = hashlib.blake2b(f"{page_num}:{sec_title}:{prefix}".encode("utf-8"), digest_size=4).hexdigest()
        parent_id = f"{document_id}_p{page_num}_{sec_slug}"

        split_texts = splitter.split_text(raw_body)
        cap_norms = {
            re.sub(r"\W+", " ", (im.original_caption or "").lower()).strip()
            for im in (extracted_images or [])
            if im.original_caption
        }
        for idx, segment in enumerate(split_texts, start=1):
            # Strip leading separator artifacts left by RecursiveCharacterTextSplitter (e.g., ". Gray leaf spot...")
            cleaned_seg = re.sub(r"^[\s.;:,–—]+", "", segment).strip()
            if len(cleaned_seg) < 40:
                continue
            # Drop standalone running footer/citation lines or exact figure-caption echoes already stored as image_caption
            seg_norm = re.sub(r"\W+", " ", cleaned_seg.lower()).strip()
            if not is_ref and len(cleaned_seg) < 150:
                if _looks_like_journal_banner(cleaned_seg) or re.search(r"\bj\s+agri\s+res\s+\d{4}\b", cleaned_seg, re.I):
                    continue
                if seg_norm in cap_norms or (CAPTION_PATTERN.match(cleaned_seg) and len(cleaned_seg.splitlines()) <= 2):
                    continue
            if not is_ref and len(cleaned_seg) < 80 and "." not in cleaned_seg:
                continue
            # Track sub-heading inside multi-section page
            active_sec = sec_title
            first_line = cleaned_seg.splitlines()[0].strip()
            if (
                len(first_line) <= 64
                and HEADING_HINT_RE.match(first_line)
                and not first_line.endswith(".")
                and not _looks_like_journal_banner(first_line)
                and not CAPTION_PATTERN.match(first_line)
            ):
                active_sec = first_line
            if REFERENCES_HEADING_RE.match(active_sec):
                is_ref = True

            detected_diseases = detect_diseases_in_text(f"{active_sec}\n{cleaned_seg}")
            if disease and disease.lower() not in [d.lower() for d in detected_diseases]:
                detected_diseases.insert(0, disease)
            chunk_disease = disease or (detected_diseases[0] if len(detected_diseases) == 1 else None)
            linked_img = None if is_ref else _find_linked_image_id(cleaned_seg, fig_lookup)

            chunks.append(
                MultimodalChunk(
                    chunk_id=f"{document_id}_p{page_num}_{prefix}{idx}",
                    document_id=document_id,
                    modality="text",
                    text=cleaned_seg,
                    crop=norm_crop,
                    disease=chunk_disease,
                    document_type=document_type,
                    page_number=page_num,
                    section_title=active_sec,
                    source_filename=source_filename,
                    source_url=source_url,
                    is_ocr=is_ocr,
                    is_ethiopian_source=is_ethiopian_source,
                    linked_asset_id=linked_img,
                    parent_chunk_id=parent_id,
                    is_reference=is_ref,
                    diseases=detected_diseases[:6],
                    token_count=estimate_tokens(cleaned_seg),
                )
            )

    for page in pages:
        # Update current section using real body heading (filter out References for body continuity)
        body_headings = [h for h in page.sections if not REFERENCES_HEADING_RE.match(h)]
        if body_headings and not (in_references or page.is_reference_page):
            current_section = body_headings[0]

        is_ocr = False
        digital_body = page.cleaned_text.strip()
        ocr_body = (ocr_map.get(page.page_number) or "").strip()
        if (not page.has_sufficient_text) and ocr_body:
            # Merge partial digital text with OCR instead of discarding valid digital header/caption text
            body = f"{digital_body}\n\n{ocr_body}".strip() if digital_body else ocr_body
            is_ocr = True
        else:
            body = digital_body

        if not body:
            continue

        if in_references or page.is_reference_page:
            in_references = True
            _emit_segments(body, page.page_number, "References", is_ocr, True, "ref")
            carry_tail = ""
            continue

        body_part, ref_part = _split_body_and_references(body)
        if carry_tail and body_part and body_part[0].islower():
            body_part = f"{carry_tail} {body_part}".strip()
        carry_tail = ""

        # If body ends mid-sentence on this page, carry the final partial clause to next page
        if body_part and not ref_part and body_part.rstrip()[-1] not in ".!?:\"')]" and len(body_part) > 120:
            last_break = max(body_part.rfind(". "), body_part.rfind("\n"))
            if last_break > 0 and len(body_part) - last_break <= 220:
                carry_tail = body_part[last_break + 1 :].strip()

        _emit_segments(body_part, page.page_number, current_section, is_ocr, False, "t")
        if ref_part:
            in_references = True
            _emit_segments(ref_part, page.page_number, "References", is_ocr, True, "ref")

    return chunks


def build_table_chunks(
    tables: List[ExtractedTableAsset],
    *,
    document_type: str,
    source_filename: str,
    source_url: Optional[str],
    is_ethiopian_source: bool,
    max_table_chars: int = 1600,
) -> List[MultimodalChunk]:
    """Keep tables structured and split oversized tables by row-group while repeating title & headers."""
    chunks: List[MultimodalChunk] = []
    for table in tables:
        if not table.searchable_text.strip():
            continue

        lines = table.searchable_text.splitlines()
        if len(table.searchable_text) <= max_table_chars or len(lines) <= 4:
            segments = [table.searchable_text]
        else:
            header_lines = lines[:2] if len(lines) >= 2 and lines[1].startswith("Columns:") else lines[:1]
            row_lines = lines[len(header_lines) :]
            header_prefix = "\n".join(header_lines)
            segments = []
            buf: List[str] = []
            buf_len = len(header_prefix)
            for row_ln in row_lines:
                if buf and buf_len + len(row_ln) + 1 > max_table_chars:
                    segments.append(header_prefix + "\n" + "\n".join(buf))
                    buf = []
                    buf_len = len(header_prefix)
                buf.append(row_ln)
                buf_len += len(row_ln) + 1
            if buf:
                segments.append(header_prefix + "\n" + "\n".join(buf))

        parent_id = f"{table.table_id}_parent"
        for idx, seg in enumerate(segments, start=1):
            detected = detect_diseases_in_text(seg)
            if table.disease and table.disease.lower() not in [d.lower() for d in detected]:
                detected.insert(0, table.disease)
            chunk_id = f"{table.table_id}_chunk" if len(segments) == 1 else f"{table.table_id}_chunk{idx}"
            chunks.append(
                MultimodalChunk(
                    chunk_id=chunk_id,
                    document_id=table.document_id,
                    modality="table",
                    text=seg,
                    crop=normalize_crop(table.crop),
                    disease=table.disease or (detected[0] if len(detected) == 1 else None),
                    document_type=document_type,
                    page_number=table.page_number,
                    section_title=table.title,
                    source_filename=source_filename,
                    source_url=source_url,
                    is_ocr=False,
                    is_ethiopian_source=is_ethiopian_source,
                    linked_asset_id=table.table_id,
                    parent_chunk_id=parent_id,
                    is_reference=False,
                    diseases=detected[:6],
                    token_count=estimate_tokens(seg),
                )
            )
    return chunks


def build_image_caption_chunks(
    images: List[ExtractedImageAsset],
    *,
    document_type: str,
    source_filename: str,
    source_url: Optional[str],
    is_ethiopian_source: bool,
    ai_descriptions: Optional[dict[str, dict[str, str]]] = None,
    verified_labels: Optional[dict[str, str]] = None,
    disease_fallback: Optional[str] = None,
) -> List[MultimodalChunk]:
    """
    Create deduplicated text-space searchable records for image captions & descriptions.
    Multiple sub-images sharing an identical scientific caption on the same page produce
    ONE caption chunk instead of exact duplicate vectors (cos=1.0).
    """
    ai_map = ai_descriptions or {}
    verified_map = verified_labels or {}
    chunks: List[MultimodalChunk] = []
    seen_caption_keys: set[tuple[str, int, str]] = set()

    for img in images:
        ai_info = ai_map.get(img.image_id, {})
        parts: List[str] = []
        if img.figure_number:
            parts.append(f"[{img.figure_number}]")
        if img.original_caption:
            parts.append(f"Original Scientific Caption: {img.original_caption}")
        if ai_info.get("visual_observations"):
            parts.append(f"Unverified Visual Observations: {ai_info['visual_observations']}")
        if ai_info.get("possible_disease_interpretation"):
            parts.append(
                f"Unverified Possible Interpretation (NOT a diagnosis): {ai_info['possible_disease_interpretation']}"
            )
        if verified_map.get(img.image_id):
            parts.append(f"Expert-Verified Label: {verified_map[img.image_id]}")
        if img.nearby_text and not parts:
            parts.append(f"Context near figure on page {img.page_number}: {img.nearby_text[:450]}")

        combined = "\n".join(parts).strip()
        if not combined:
            continue

        dedup_key = (img.document_id, img.page_number, re.sub(r"\s+", " ", combined.lower()))
        if dedup_key in seen_caption_keys:
            continue
        seen_caption_keys.add(dedup_key)

        detected = detect_diseases_in_text(combined)
        verified_label = verified_map.get(img.image_id)
        if verified_label and verified_label.lower() not in [d.lower() for d in detected]:
            detected.insert(0, verified_label)

        chunks.append(
            MultimodalChunk(
                chunk_id=f"{img.image_id}_cap",
                document_id=img.document_id,
                modality="image_caption",
                text=combined,
                crop=normalize_crop(img.crop),
                disease=verified_label or disease_fallback or (detected[0] if len(detected) == 1 else None),
                document_type=document_type,
                page_number=img.page_number,
                section_title=img.figure_number or f"Figure (Page {img.page_number})",
                source_filename=source_filename,
                source_url=source_url,
                is_ocr=False,
                is_ethiopian_source=is_ethiopian_source,
                linked_asset_id=img.image_id,
                parent_chunk_id=f"{document_id_safe(img.document_id)}_p{img.page_number}_fig",
                is_reference=False,
                diseases=detected[:6],
                token_count=estimate_tokens(combined),
            )
        )
    return chunks


def document_id_safe(document_id: str) -> str:
    return document_id or "doc"
