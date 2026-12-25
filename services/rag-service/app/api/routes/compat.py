from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline
from app.core.config import detect_ethiopian_source, normalize_crop
from app.database.session import get_db
from app.models.document import DocumentRecord
from app.services.pdf_loader import compute_sha256, store_original_pdf
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(tags=["express-compat"])


@router.get("/protocols")
def compat_search_protocols(
    q: str = Query(""),
    crop: Optional[str] = Query(None),
    condition: Optional[str] = Query(None),
    top_k: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> dict:
    """Compatibility route for services/backend/src/services/rag-client.service.ts."""
    effective_query = q.strip() or condition or crop or "crop disease management"
    hits = pipeline.retriever.search_text(
        db,
        effective_query,
        crop=crop,
        disease=condition,
        top_k=top_k,
    )
    return {
        "query": effective_query,
        "results": [
            {
                "document_id": h.document_id,
                "source_title": h.document_title,
                "source_url": h.source_url,
                "crop": h.crop,
                "condition": h.disease,
                "page_number": h.page_number,
                "score": h.score,
                "passage": h.content,
            }
            for h in hits
        ],
    }


@router.post("/ingest", status_code=201)
async def compat_ingest_document(
    file: UploadFile = File(...),
    source_title: str = Form(...),
    source_url: Optional[str] = Form(None),
    crop: str = Form("tomato"),
    condition: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> dict:
    """Compatibility route matching Express backend ragClient.ingestDocument()."""
    file_bytes = await file.read()
    norm_crop = normalize_crop(crop)
    file_hash = compute_sha256(file_bytes)
    existing = db.query(DocumentRecord).filter(DocumentRecord.file_hash == file_hash).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Document already ingested (id={existing.id}).")

    doc_id = f"doc-{norm_crop}-{uuid.uuid4().hex[:8]}"
    try:
        stored = store_original_pdf(file_bytes, file.filename or "document.pdf", doc_id, norm_crop, "disease_management")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    doc = DocumentRecord(
        id=doc_id,
        title=source_title.strip(),
        filename=stored.filename,
        file_hash=stored.file_hash,
        storage_path=stored.relative_path,
        file_size_bytes=stored.file_size_bytes,
        crop=norm_crop,
        document_type="disease_management",
        disease=condition,
        source_url=source_url,
        is_ethiopian_source=detect_ethiopian_source(source_title, source_url),
        page_count=stored.page_count,
        status="UPLOADED",
    )
    db.add(doc)
    db.commit()
    processed = pipeline.process_document_in_session(db, doc.id)
    return {
        "document_id": processed.id,
        "status": processed.status,
        "chunk_count": processed.chunk_count,
        "image_count": processed.image_count,
        "table_count": processed.table_count,
    }
