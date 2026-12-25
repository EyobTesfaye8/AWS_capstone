from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, List, Optional

import fitz

from app.core.config import get_settings, normalize_crop
from app.core.logging import get_logger

logger = get_logger(__name__)

TABLE_TITLE_PATTERN = re.compile(r"(Table\s*\d+(?:\.\d+)*\s*[:.\-–—]?[^\n]{0,120})", re.IGNORECASE)


@dataclass
class ExtractedTableAsset:
    table_id: str
    document_id: str
    page_number: int
    title: str
    headers: List[str]
    rows: List[List[str]]
    searchable_text: str
    json_path: str
    crop: str
    disease: Optional[str]


def _clean_cell(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def table_to_searchable_text(title: str, headers: List[str], rows: List[List[str]], page_number: int) -> str:
    """Convert a structured table into header-preserving searchable text."""
    lines: List[str] = []
    heading = title.strip() or f"Table on page {page_number}"
    lines.append(f"{heading} (Page {page_number})")
    if headers:
        lines.append("Columns: " + " | ".join(headers))
    for row_idx, row in enumerate(rows, start=1):
        if headers and len(headers) == len(row):
            pairs = [f"{h}: {v}" for h, v in zip(headers, row) if v]
            if pairs:
                lines.append(f"Row {row_idx}: " + "; ".join(pairs))
        else:
            vals = [v for v in row if v]
            if vals:
                lines.append(f"Row {row_idx}: " + " | ".join(vals))
    return "\n".join(lines).strip()


def extract_tables_from_pdf(
    pdf_path: Path | str,
    document_id: str,
    crop: str,
    disease: Optional[str] = None,
    page_texts: Optional[dict[int, str]] = None,
) -> List[ExtractedTableAsset]:
    """Extract structured tables using PyMuPDF's built-in table finder and save JSON backups."""
    settings = get_settings()
    norm_crop = normalize_crop(crop)
    out_dir = settings.extracted_tables_dir / norm_crop
    out_dir.mkdir(parents=True, exist_ok=True)

    assets: List[ExtractedTableAsset] = []
    doc = fitz.open(str(pdf_path))
    try:
        for page_index in range(doc.page_count):
            page = doc[page_index]
            page_num = page_index + 1
            if not hasattr(page, "find_tables"):
                continue
            try:
                finder = page.find_tables()
                tables = finder.tables if finder else []
            except Exception as exc:
                logger.debug("Table detection skipped on page %d: %s", page_num, exc)
                continue

            text_for_titles = (page_texts or {}).get(page_num, "")
            title_matches = TABLE_TITLE_PATTERN.findall(text_for_titles)

            for tbl_idx, tbl in enumerate(tables):
                raw_rows = tbl.extract() or []
                cleaned_rows = [[_clean_cell(c) for c in row] for row in raw_rows]
                cleaned_rows = [r for r in cleaned_rows if any(cell for cell in r)]
                if len(cleaned_rows) < 2:
                    continue

                headers = cleaned_rows[0]
                body_rows = cleaned_rows[1:]
                # Normalize row widths to header width
                num_cols = len(headers)
                normalized_rows = [
                    r + [""] * max(0, num_cols - len(r))
                    for r in (row[:num_cols] for row in body_rows)
                ]

                title = title_matches[tbl_idx].strip() if tbl_idx < len(title_matches) else f"Table {tbl_idx + 1} (Page {page_num})"
                table_id = f"{document_id}_p{page_num}_tbl{tbl_idx + 1}"
                searchable = table_to_searchable_text(title, headers, normalized_rows, page_num)

                json_file = out_dir / f"{table_id}.json"
                payload = {
                    "table_id": table_id,
                    "document_id": document_id,
                    "page_number": page_num,
                    "title": title,
                    "headers": headers,
                    "rows": normalized_rows,
                    "crop": norm_crop,
                    "disease": disease,
                }
                json_file.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

                assets.append(
                    ExtractedTableAsset(
                        table_id=table_id,
                        document_id=document_id,
                        page_number=page_num,
                        title=title,
                        headers=headers,
                        rows=normalized_rows,
                        searchable_text=searchable,
                        json_path=json_file.as_posix(),
                        crop=norm_crop,
                        disease=disease,
                    )
                )
    finally:
        doc.close()

    logger.info("Extracted %d table(s) from document %s", len(assets), document_id)
    return assets
