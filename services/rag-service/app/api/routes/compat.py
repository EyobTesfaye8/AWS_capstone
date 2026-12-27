from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline, require_admin_access
from app.core.config import detect_ethiopian_source, normalize_crop
from app.database.session import get_db
from app.models.document import DocumentRecord, TextChunkRecord
from app.services.pdf_loader import compute_sha256, store_original_pdf
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(tags=["express-compat"])


@router.get("/protocols")
def compat_search_protocols(
    q: str = Query(""),
    crop: Optional[str] = Query(None),
    condition: Optional[str] = Query(None),
    growth_stage: Optional[str] = Query(None),
    top_k: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> dict:
    """Compatibility route for services/backend/src/services/rag-client.service.ts."""
    parts = [p.strip() for p in (q, condition, growth_stage) if p and p.strip()]
    effective_query = " ".join(parts) or crop or "crop disease management"
    hits, _imgs, _counts = pipeline.retriever.hybrid_retrieve(
        db,
        question=effective_query,
        crop=crop,
        top_k=top_k,
        include_images=False,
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
                "growth_stage": growth_stage,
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
    _auth: None = Depends(require_admin_access),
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


@router.put("/documents/{document_id}")
async def compat_update_document(
    document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    """Compatibility route matching Express backend ragClient.updateDocument() (JSON or multipart)."""
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")

    content_type = (request.headers.get("content-type") or "").lower()
    replacement_bytes: Optional[bytes] = None
    replacement_filename: Optional[str] = None
    meta: dict = {}

    if "multipart/form-data" in content_type:
        form = await request.form()
        for key in ("source_title", "source_url", "crop", "condition"):
            val = form.get(key)
            if isinstance(val, str) and val.strip():
                meta[key] = val.strip()
        upload = form.get("file")
        if upload is not None and hasattr(upload, "read"):
            replacement_bytes = await upload.read()
            replacement_filename = getattr(upload, "filename", None) or doc.filename
    else:
        body = await request.json()
        if isinstance(body, dict):
            meta = {k: v for k, v in body.items() if v is not None and str(v).strip() != ""}

    vec_updates: dict = {}
    if meta.get("source_title"):
        doc.title = str(meta["source_title"]).strip()
    if meta.get("source_url"):
        doc.source_url = str(meta["source_url"]).strip()
        vec_updates["source_url"] = doc.source_url
    if meta.get("crop"):
        doc.crop = normalize_crop(str(meta["crop"]))
        vec_updates["crop"] = doc.crop
        db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"crop": doc.crop})
    if meta.get("condition"):
        doc.disease = str(meta["condition"]).strip()
        vec_updates["disease"] = doc.disease
        db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"disease": doc.disease})

    if replacement_bytes:
        stored = store_original_pdf(replacement_bytes, replacement_filename or doc.filename, doc.id, doc.crop, doc.document_type)
        doc.filename = stored.filename
        doc.file_hash = stored.file_hash
        doc.storage_path = stored.relative_path
        doc.file_size_bytes = stored.file_size_bytes
        doc.page_count = stored.page_count
        db.commit()
        processed = pipeline.process_document_in_session(db, doc.id)
        return {
            "document_id": processed.id,
            "status": processed.status,
            "chunk_count": processed.chunk_count,
            "image_count": processed.image_count,
            "table_count": processed.table_count,
        }

    db.commit()
    db.refresh(doc)
    if vec_updates:
        pipeline.vector_store.update_document_metadata(doc.id, vec_updates)
        pipeline.lexical_index.invalidate()
    return {
        "document_id": doc.id,
        "status": doc.status,
        "source_title": doc.title,
        "crop": doc.crop,
        "condition": doc.disease,
    }
