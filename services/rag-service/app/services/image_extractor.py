from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Tuple

try:
    import pymupdf as fitz
except ImportError:
    import fitz

from app.core.config import get_settings, normalize_crop
from app.core.logging import get_logger

logger = get_logger(__name__)

FIG_NUMBER_PATTERN = re.compile(r"(Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*)", re.IGNORECASE)
CAPTION_BLOCK_RE = re.compile(
    r"^\s*(?:Fig(?:ure)?\.?\s*\d+(?:\.\d+)*|Plate\s*\d+(?:\.\d+)*|Photo\s*\d+)\s*[:.\-–—]?",
    re.IGNORECASE,
)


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


def _pair_caption_and_nearby_by_bbox(
    img_bbox: Optional[fitz.Rect],
    text_blocks: list,
    page_captions: List[str],
    image_index: int,
) -> Tuple[Optional[str], str, str]:
    """
    Associate an extracted image with its nearest caption block and local explanatory text
    using PyMuPDF bounding-box coordinates instead of array-index clamping.
    """
    caption = ""
    figure_number: Optional[str] = None
    nearby = ""

    if img_bbox is not None and text_blocks:
        img_cy = (float(img_bbox.y0) + float(img_bbox.y1)) * 0.5
        img_cx = (float(img_bbox.x0) + float(img_bbox.x1)) * 0.5

        best_cap: Optional[Tuple[float, str]] = None
        neighbor_texts: List[Tuple[float, str]] = []

        for blk in text_blocks:
            if len(blk) < 7 or blk[6] != 0:
                continue
            txt = re.sub(r"\s+", " ", (blk[4] or "")).strip()
            if not txt:
                continue
            bx0, by0, bx1, by1 = float(blk[0]), float(blk[1]), float(blk[2]), float(blk[3])
            b_cx = (bx0 + bx1) * 0.5
            b_cy = (by0 + by1) * 0.5
            v_gap = min(abs(by0 - float(img_bbox.y1)), abs(float(img_bbox.y0) - by1))
            h_overlap = max(0.0, min(bx1, float(img_bbox.x1)) - max(bx0, float(img_bbox.x0)))
            dist = v_gap + 0.15 * abs(b_cx - img_cx)

            if CAPTION_BLOCK_RE.match(txt) and v_gap <= 95.0:
                # Strongly prefer captions directly below (or overlapping horizontally) the image
                penalty = 0.0 if by0 >= float(img_bbox.y0) else 25.0
                if h_overlap <= 0 and abs(b_cx - img_cx) > 220.0:
                    penalty += 80.0
                score = dist + penalty
                if best_cap is None or score < best_cap[0]:
                    best_cap = (score, txt)
            elif len(txt) >= 25 and not re.search(r"copyright\s*©|open access journal", txt, re.I):
                neighbor_texts.append((abs(b_cy - img_cy), txt))

        if best_cap:
            caption = best_cap[1][:500]
            match = FIG_NUMBER_PATTERN.search(caption)
            if match:
                figure_number = match.group(1)

        neighbor_texts.sort(key=lambda t: t[0])
        nearby = " ".join(t[1] for t in neighbor_texts[:2])[:600].strip()
    elif page_captions:
        # Fallback when rendered page has no individual image bbox
        caption = page_captions[min(image_index, len(page_captions) - 1)]
        match = FIG_NUMBER_PATTERN.search(caption)
        if match:
            figure_number = match.group(1)

    return figure_number, caption, nearby


def _is_likely_decorative_logo(
    img_bbox: Optional[fitz.Rect],
    page_height: float,
    width: int,
    height: int,
    caption: str,
    is_reference_page: bool,
) -> bool:
    """Filter out journal header logos, footer badges, extreme aspect banners, and reference-page graphics."""
    if width <= 0 or height <= 0:
        return True
    aspect = max(width / height, height / width)
    if aspect > 4.2:
        return True
    if is_reference_page and not caption:
        return True
    if img_bbox is not None and not caption:
        # Uncaptioned graphic living strictly in top header or bottom footer margin
        in_top_margin = float(img_bbox.y1) <= min(78.0, page_height * 0.11)
        in_bottom_margin = float(img_bbox.y0) >= max(page_height - 78.0, page_height * 0.89)
        if in_top_margin or in_bottom_margin:
            return True
        if width < 140 and height < 140:
            return True
    return False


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
    reference_pages: Optional[set[int]] = None,
) -> tuple[List[ExtractedImageAsset], dict[int, str]]:
    """
    Extract embedded scientific figures using bounding-box caption association,
    filtering out decorative logos/banners/reference-page graphics and duplicate image bytes.
    Also renders scanned pages for OCR and caption-bearing vector diagram pages.
    """
    settings = get_settings()
    norm_crop = normalize_crop(crop)
    out_dir = settings.extracted_images_dir / norm_crop
    out_dir.mkdir(parents=True, exist_ok=True)

    assets: List[ExtractedImageAsset] = []
    rendered_paths: dict[int, str] = {}
    scanned_set = render_scanned_pages or set()
    ref_set = reference_pages or set()
    seen_xrefs: set[int] = set()
    seen_hashes: set[str] = set()
    rendered_count = 0

    doc = fitz.open(str(pdf_path))
    try:
        for page_index in range(doc.page_count):
            page_num = page_index + 1
            page = doc[page_index]
            page_h = float(page.rect.height)
            page_text = page_texts.get(page_num, "")
            captions = page_captions.get(page_num, [])
            text_blocks = page.get_text("blocks") or []

            raw_images = page.get_images(full=True)
            embedded_on_page = 0

            for img_info in raw_images:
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

                raw_bytes = extracted["image"]
                img_hash = hashlib.sha256(raw_bytes).hexdigest()
                if img_hash in seen_hashes:
                    continue

                rects = []
                try:
                    rects = page.get_image_rects(xref) or []
                except Exception:
                    pass
                img_bbox = rects[0] if rects else None

                fig_num, orig_cap, nearby = _pair_caption_and_nearby_by_bbox(
                    img_bbox, text_blocks, captions, embedded_on_page
                )
                if _is_likely_decorative_logo(img_bbox, page_h, width, height, orig_cap, page_num in ref_set):
                    seen_xrefs.add(xref)
                    continue

                if not nearby and page_text:
                    nearby = page_text[:450].strip()

                ext = str(extracted.get("ext", "png")).lower()
                image_id = f"{document_id}_p{page_num}_img{embedded_on_page + 1}"

                if ext not in {"png", "jpg", "jpeg", "webp"}:
                    # PDFs often embed JPEG2000 (jp2/jpx), TIFF, or JBIG2 which browsers cannot
                    # render inside <img> tags. Transcode to real browser-safe PNG via Pillow.
                    import io
                    from PIL import Image

                    ext = "png"
                    image_file = out_dir / f"{image_id}.{ext}"
                    try:
                        with Image.open(io.BytesIO(raw_bytes)) as pil_img:
                            if pil_img.mode not in ("RGB", "RGBA", "L"):
                                pil_img = pil_img.convert("RGB")
                            elif pil_img.mode == "L":
                                pil_img = pil_img.convert("RGB")
                            pil_img.save(str(image_file), format="PNG")
                            width, height = pil_img.size
                    except Exception as conv_exc:
                        logger.warning(
                            "Failed to convert non-web image (%s) for %s: %s; skipping.",
                            extracted.get("ext"),
                            image_id,
                            conv_exc,
                        )
                        continue
                else:
                    image_file = out_dir / f"{image_id}.{ext}"
                    image_file.write_bytes(raw_bytes)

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
                seen_hashes.add(img_hash)
                embedded_on_page += 1

            # Render scanned pages for OCR, or vector-diagram pages with captions when no embedded image exists
            needs_render = page_num in scanned_set
            if render_visual_pages and not needs_render and embedded_on_page == 0 and page_num not in ref_set:
                has_caption = bool(captions)
                has_drawings = len(page.get_drawings()) >= 12
                if has_caption or has_drawings:
                    needs_render = True

            if needs_render and (page_num in scanned_set or rendered_count < settings.max_rendered_pages_per_doc):
                r_path, r_w, r_h = render_pdf_page(doc, page_index, document_id, norm_crop)
                rendered_paths[page_num] = r_path
                rendered_count += 1

                if embedded_on_page == 0 and page_num not in ref_set and (captions or len(page.get_drawings()) >= 12):
                    fig_num, orig_cap, nearby = _pair_caption_and_nearby_by_bbox(None, text_blocks, captions, 0)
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
                            nearby_text=nearby or page_text[:450].strip(),
                            width=r_w,
                            height=r_h,
                            extraction_method="rendered_page",
                        )
                    )
    finally:
        doc.close()

    logger.info(
        "Extracted %d image asset(s) and %d rendered page(s) from %s",
        len(assets),
        len(rendered_paths),
        original_filename,
    )
    return assets, rendered_paths
