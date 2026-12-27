"""CLI script to ingest the existing agricultural PDFs from AWS_capstone/rag/data/."""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_ROOT))

from app.core.config import detect_ethiopian_source, get_settings, normalize_crop  # noqa: E402
from app.core.logging import setup_logging  # noqa: E402
from app.database.session import get_session_factory, init_db  # noqa: E402
from app.models.document import DocumentRecord  # noqa: E402
from app.services.pdf_loader import compute_sha256, store_original_pdf  # noqa: E402
from app.services.rag_pipeline import RagPipelineOrchestrator  # noqa: E402


def ingest_directory(data_dir: Path) -> None:
    setup_logging("INFO")
    settings = get_settings()
    settings.ensure_directories()
    init_db(settings.database_url)
    pipeline = RagPipelineOrchestrator()
    session_factory = get_session_factory()

    if not data_dir.exists():
        print(f"Data directory not found: {data_dir}")
        sys.exit(1)

    pdfs = sorted(data_dir.rglob("*.pdf"))
    print(f"Found {len(pdfs)} PDF(s) under {data_dir}")

    with session_factory() as db:
        for pdf_path in pdfs:
            crop = normalize_crop(pdf_path.parent.name)
            file_bytes = pdf_path.read_bytes()
            file_hash = compute_sha256(file_bytes)
            existing = db.query(DocumentRecord).filter(DocumentRecord.file_hash == file_hash).first()
            if existing:
                print(f"[SKIP] Duplicate already ingested: {pdf_path.name} (id={existing.id})")
                continue

            doc_id = f"doc-{crop}-{uuid.uuid4().hex[:8]}"
            doc_type = "pest_management" if "pest" in pdf_path.stem.lower() else (
                "disease_management" if "disease" in pdf_path.stem.lower() else "crop_production"
            )
            stored = store_original_pdf(file_bytes, pdf_path.name, doc_id, crop, doc_type)
            title = stored.pdf_metadata.get("title") or pdf_path.stem.replace("-", " ").replace("_", " ").title()
            record = DocumentRecord(
                id=doc_id,
                title=title,
                filename=stored.filename,
                file_hash=stored.file_hash,
                storage_path=stored.relative_path,
                file_size_bytes=stored.file_size_bytes,
                crop=crop,
                document_type=doc_type,
                author=stored.pdf_metadata.get("author") or "Unknown Author",
                is_ethiopian_source=detect_ethiopian_source(title, pdf_path.name),
                page_count=stored.page_count,
                status="UPLOADED",
            )
            db.add(record)
            db.commit()

            processed = pipeline.process_document_in_session(db, doc_id)
            print(
                f"[{processed.status}] {pdf_path.name} -> crop={crop}, pages={processed.page_count}, "
                f"chunks={processed.chunk_count}, tables={processed.table_count}, "
                f"images={processed.image_count}, ocr_pages={processed.ocr_page_count}"
            )


if __name__ == "__main__":
    default_data_dir = SERVICE_ROOT.parent.parent / "rag" / "data"
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else default_data_dir
    ingest_directory(target)
