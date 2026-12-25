from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

import fitz

from app.core.config import get_settings, normalize_crop
from app.core.logging import get_logger

logger = get_logger(__name__)

FIG_NUMBER_PATTERN = re.compile(r"(Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*)", re.IGNORECASE)


@dataclass
class ExtractedImageAsset:
    image_id: str
    document_id: str
    original_pdf_filename: str
    page_number: int
    image_path: str
    crop: str
    figure_number: Optional[str]
    original_caption: str
    nearby_text: str
    width: int
    height: int
    extraction_method: str  # embedded | rendered_page


def _extract_nearby_caption(page_captions: List[str], page_text: str, image_index: int) -> tuple[Optional[str], str, str]:
    caption = ""
    figure_number: Optional[str] = None
    if page_captions:
        caption = page_captions[min(image_index, len(page_captions) - 1)]
        match = FIG_NUMBER_PATTERN.search(caption)
        if match:
            figure_number = match.group(1)
    nearby = page_text[:600].strip()
    return figure_number, caption, nearby


def render_pdf_page(pdf_doc: fitz.Document, page_index: int, document_id: str, crop: str, dpi: int | None = None) -> tuple[str, int, int]:
    """Render a full PDF page to PNG under storage/rendered_pages/<crop>/."""
    settings = get_settings()
    norm_crop = normalize_crop(crop)
    out_dir = settings.rendered_pages_dir / norm_crop
    out_dir.mkdir(parents=True, exist_ok=True)

    target_dpi = dpi or settings.render_dpi
    page = pdf_doc[page_index]
    pix = page.get_pixmap(dpi=target_dpi, alpha=False)
    out_path = out_dir / f"{document_id}_page_{page_index + 1}.png"
    pix.save(str(out_path))
    return out_path.as_posix(), int(pix.width), int(pix.height)


def extract_images_from_pdf(
    pdf_path: Path | str,
    document_id: str,
    original_filename: str,
    crop: str,
    page_texts: dict[int, str],
    page_captions: dict[int, List[str]],
    render_visual_pages: bool = True,
    render_scanned_pages: Optional[set[int]] = None,
) -> tuple[List[ExtractedImageAsset], dict[int, str]]:
    """
    Extract embedded images AND render full pages when visual drawings/charts or scanned content
    appear without independent embedded image objects.
    Returns (image_assets, rendered_page_paths_by_page_number).
    """
    settings = get_settings()
    norm_crop = normalize_crop(crop)
    out_dir = settings.extracted_images_dir / norm_crop
    out_dir.mkdir(parents=True, exist_ok=True)

    assets: List[ExtractedImageAsset] = []
    rendered_paths: dict[int, str] = {}
    scanned_set = render_scanned_pages or set()
    seen_xrefs: set[int] = set()
    rendered_count = 0

    doc = fitz.open(str(pdf_path))
    try:
        for page_index in range(doc.page_count):
            page_num = page_index + 1
            page = doc[page_index]
            page_text = page_texts.get(page_num, "")
            captions = page_captions.get(page_num, [])

            raw_images = page.get_images(full=True)
            embedded_on_page = 0

            for img_idx, img_info in enumerate(raw_images):
                xref = int(img_info[0])
                if xref in seen_xrefs:
                    continue
                try:
                    extracted = doc.extract_image(xref)
                except Exception as exc:
                    logger.debug("Skipping image xref=%s on page %d: %s", xref, page_num, exc)
                    continue

                width = int(extracted.get("width", 0))
                height = int(extracted.get("height", 0))
                if width < settings.min_image_width or height < settings.min_image_height:
                    continue

                ext = str(extracted.get("ext", "png")).lower()
                if ext not in {"png", "jpg", "jpeg", "webp"}:
                    ext = "png"

                image_id = f"{document_id}_p{page_num}_img{embedded_on_page + 1}"
                image_file = out_dir / f"{image_id}.{ext}"
                image_file.write_bytes(extracted["image"])

                fig_num, orig_cap, nearby = _extract_nearby_caption(captions, page_text, embedded_on_page)
                assets.append(
                    ExtractedImageAsset(
                        image_id=image_id,
                        document_id=document_id,
                        original_pdf_filename=original_filename,
                        page_number=page_num,
                        image_path=image_file.as_posix(),
                        crop=norm_crop,
                        figure_number=fig_num,
                        original_caption=orig_cap,
                        nearby_text=nearby,
                        width=width,
                        height=height,
                        extraction_method="embedded",
                    )
                )
                seen_xrefs.add(xref)
                embedded_on_page += 1

            # Also render pages that contain vector diagrams/captions without embedded images,
            # or scanned pages requiring OCR.
            needs_render = page_num in scanned_set
            if render_visual_pages and not needs_render and embedded_on_page == 0:
                has_caption = bool(captions)
                has_drawings = len(page.get_drawings()) >= 12
                if has_caption or has_drawings:
                    needs_render = True

            if needs_render and rendered_count < settings.max_rendered_pages_per_doc:
                r_path, r_w, r_h = render_pdf_page(doc, page_index, document_id, norm_crop)
                rendered_paths[page_num] = r_path
                rendered_count += 1

                # Keep rendered visual figure page as a searchable visual asset when no embedded images exist
                if embedded_on_page == 0 and (captions or len(page.get_drawings()) >= 12):
                    fig_num, orig_cap, nearby = _extract_nearby_caption(captions, page_text, 0)
                    assets.append(
                        ExtractedImageAsset(
                            image_id=f"{document_id}_p{page_num}_render",
                            document_id=document_id,
                            original_pdf_filename=original_filename,
                            page_number=page_num,
                            image_path=r_path,
                            crop=norm_crop,
                            figure_number=fig_num,
                            original_caption=orig_cap,
                            nearby_text=nearby,
                            width=r_w,
                            height=r_h,
                            extraction_method="rendered_page",
                        )
                    )
    finally:
        doc.close()

    logger.info("Extracted %d image asset(s) and %d rendered page(s) from %s", len(assets), len(rendered_paths), original_filename)
    return assets, rendered_paths
