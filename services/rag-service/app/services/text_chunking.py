from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.core.config import get_settings, normalize_crop
from app.services.image_extractor import ExtractedImageAsset
from app.services.table_extractor import ExtractedTableAsset
from app.services.text_extractor import ExtractedPageText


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
    token_count: int = 0


def estimate_tokens(text: str) -> int:
    return max(1, len(text.split()))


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
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> List[MultimodalChunk]:
    """
    Split digital and OCR text using LangChain RecursiveCharacterTextSplitter
    (default 1000 chars / 150 overlap) while preserving page numbers, sections, and OCR provenance.
    """
    settings = get_settings()
    size = chunk_size or settings.chunk_size
    overlap = chunk_overlap if chunk_overlap is not None else settings.chunk_overlap
    norm_crop = normalize_crop(crop)

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=size,
        chunk_overlap=overlap,
        separators=["\n\n", "\n", ". ", "; ", " ", ""],
    )

    chunks: List[MultimodalChunk] = []
    ocr_map = ocr_pages or {}
    current_section = "General"

    for page in pages:
        if page.sections:
            current_section = page.sections[0]

        is_ocr = False
        body = page.cleaned_text.strip()
        if (not page.has_sufficient_text) and page.page_number in ocr_map and ocr_map[page.page_number].strip():
            body = ocr_map[page.page_number].strip()
            is_ocr = True

        if not body:
            continue

        split_texts = splitter.split_text(body)
        for idx, segment in enumerate(split_texts, start=1):
            cleaned_seg = segment.strip()
            if len(cleaned_seg) < 25:
                continue
            chunks.append(
                MultimodalChunk(
                    chunk_id=f"{document_id}_p{page.page_number}_t{idx}",
                    document_id=document_id,
                    modality="text",
                    text=cleaned_seg,
                    crop=norm_crop,
                    disease=disease,
                    document_type=document_type,
                    page_number=page.page_number,
                    section_title=current_section,
                    source_filename=source_filename,
                    source_url=source_url,
                    is_ocr=is_ocr,
                    is_ethiopian_source=is_ethiopian_source,
                    token_count=estimate_tokens(cleaned_seg),
                )
            )

    return chunks


def build_table_chunks(
    tables: List[ExtractedTableAsset],
    *,
    document_type: str,
    source_filename: str,
    source_url: Optional[str],
    is_ethiopian_source: bool,
) -> List[MultimodalChunk]:
    """Keep tables structured and linked to their JSON asset representation."""
    chunks: List[MultimodalChunk] = []
    for table in tables:
        if not table.searchable_text.strip():
            continue
        chunks.append(
            MultimodalChunk(
                chunk_id=f"{table.table_id}_chunk",
                document_id=table.document_id,
                modality="table",
                text=table.searchable_text,
                crop=normalize_crop(table.crop),
                disease=table.disease,
                document_type=document_type,
                page_number=table.page_number,
                section_title=table.title,
                source_filename=source_filename,
                source_url=source_url,
                is_ocr=False,
                is_ethiopian_source=is_ethiopian_source,
                linked_asset_id=table.table_id,
                token_count=estimate_tokens(table.searchable_text),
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
    Create text-space searchable records for image captions & descriptions ONLY,
    keeping original image binaries independent and unverified AI descriptions clearly labeled.
    """
    ai_map = ai_descriptions or {}
    verified_map = verified_labels or {}
    chunks: List[MultimodalChunk] = []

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

        chunks.append(
            MultimodalChunk(
                chunk_id=f"{img.image_id}_cap",
                document_id=img.document_id,
                modality="image_caption",
                text=combined,
                crop=normalize_crop(img.crop),
                disease=verified_map.get(img.image_id) or disease_fallback,
                document_type=document_type,
                page_number=img.page_number,
                section_title=img.figure_number or f"Figure (Page {img.page_number})",
                source_filename=source_filename,
                source_url=source_url,
                is_ocr=False,
                is_ethiopian_source=is_ethiopian_source,
                linked_asset_id=img.image_id,
                token_count=estimate_tokens(combined),
            )
        )
    return chunks
