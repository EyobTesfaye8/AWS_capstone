from __future__ import annotations

import hashlib
import shutil
from dataclasses import dataclass
from pathlib import Path

import fitz  # PyMuPDF

from app.core.config import DOCUMENT_TYPE_FOLDERS, get_settings, normalize_crop
from app.core.logging import get_logger

logger = get_logger(__name__)


@dataclass
class ValidatedPdf:
    filename: str
    storage_path: Path
    relative_path: str
    file_hash: str
    file_size_bytes: int
    page_count: int
    pdf_metadata: dict[str, str]


def compute_sha256(file_bytes: bytes) -> str:
    return hashlib.sha256(file_bytes).hexdigest()


def sanitize_filename(filename: str) -> str:
    name = Path(filename).name.strip()
    safe = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in name)
    if not safe.lower().endswith(".pdf"):
        safe = f"{safe}.pdf"
    return safe or "document.pdf"


def validate_pdf_bytes(file_bytes: bytes, filename: str, max_size_bytes: int) -> tuple[int, dict[str, str]]:
    """Verify PDF magic header, size limits, and readability using PyMuPDF."""
    if not file_bytes:
        raise ValueError(f"Uploaded file '{filename}' is empty.")
    if len(file_bytes) > max_size_bytes:
        mb = max_size_bytes / (1024 * 1024)
        raise ValueError(f"Uploaded file '{filename}' exceeds the {mb:.0f} MB limit.")
    if not file_bytes.lstrip()[:5] == b"%PDF-":
        raise ValueError(f"File '{filename}' is not a valid PDF (missing %PDF- header).")

    try:
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        page_count = doc.page_count
        raw_meta = doc.metadata or {}
        doc.close()
    except Exception as exc:
        raise ValueError(f"PDF '{filename}' could not be opened or is corrupted: {exc}") from exc

    if page_count <= 0:
        raise ValueError(f"PDF '{filename}' contains no pages.")

    metadata = {
        k: str(v).strip()
        for k, v in raw_meta.items()
        if v is not None and str(v).strip()
    }
    return page_count, metadata


def store_original_pdf(
    file_bytes: bytes,
    filename: str,
    document_id: str,
    crop: str,
    document_type: str,
) -> ValidatedPdf:
    """Validate and persist the original PDF under storage/original_pdfs/<crop>/<type>/."""
    settings = get_settings()
    settings.ensure_directories()

    safe_name = sanitize_filename(filename)
    page_count, pdf_metadata = validate_pdf_bytes(file_bytes, safe_name, settings.max_upload_size_bytes)

    norm_crop = normalize_crop(crop)
    type_folder = DOCUMENT_TYPE_FOLDERS.get(document_type, "research")
    dest_dir = settings.original_pdfs_dir / norm_crop / type_folder
    dest_dir.mkdir(parents=True, exist_ok=True)

    dest_path = dest_dir / f"{document_id}_{safe_name}"
    dest_path.write_bytes(file_bytes)

    rel_path = dest_path.as_posix()
    file_hash = compute_sha256(file_bytes)

    logger.info("Stored PDF %s (%d pages, %d bytes) -> %s", safe_name, page_count, len(file_bytes), rel_path)
    return ValidatedPdf(
        filename=safe_name,
        storage_path=dest_path,
        relative_path=rel_path,
        file_hash=file_hash,
        file_size_bytes=len(file_bytes),
        page_count=page_count,
        pdf_metadata=pdf_metadata,
    )


def open_pdf(pdf_path: Path | str) -> fitz.Document:
    path = Path(pdf_path)
    if not path.exists():
        raise FileNotFoundError(f"PDF file not found: {path}")
    return fitz.open(str(path))


def remove_document_files(storage_path: str, document_id: str) -> None:
    """Clean up original PDF and extracted assets for a deleted document."""
    settings = get_settings()
    pdf_file = Path(storage_path)
    if pdf_file.exists():
        try:
            pdf_file.unlink()
        except OSError as exc:
            logger.warning("Failed to delete PDF %s: %s", pdf_file, exc)

    for root_dir in (
        settings.extracted_images_dir,
        settings.rendered_pages_dir,
        settings.extracted_tables_dir,
    ):
        if not root_dir.exists():
            continue
        for candidate in root_dir.rglob(f"{document_id}*"):
            try:
                if candidate.is_dir():
                    shutil.rmtree(candidate, ignore_errors=True)
                else:
                    candidate.unlink(missing_ok=True)
            except OSError:
                pass
