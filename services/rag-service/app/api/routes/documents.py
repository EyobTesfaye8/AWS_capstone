from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline, require_admin_access
from app.core.config import detect_ethiopian_source, normalize_crop
from app.database.session import get_db
from app.models.document import (
    DocumentPageRecord,
    DocumentRecord,
    ExtractedImageRecord,
    ExtractedTableRecord,
    ProcessingLogRecord,
    TextChunkRecord,
)
from app.schemas.document import (
    DocumentAssetsResponse,
    DocumentPageResponse,
    DocumentResponse,
    DocumentUpdateRequest,
    ExtractedImageResponse,
    ExtractedImageUpdateRequest,
    ExtractedTableResponse,
    ProcessDocumentRequest,
    ProcessingStatusResponse,
)
from app.services.pdf_loader import compute_sha256, remove_document_files, store_original_pdf
from app.services.rag_pipeline import RagPipelineOrchestrator, to_processing_status

router = APIRouter(prefix="/api/v1", tags=["documents"])


def _doc_to_response(doc: DocumentRecord) -> DocumentResponse:
    return DocumentResponse(
        id=doc.id,
        title=doc.title,
        filename=doc.filename,
        crop=doc.crop,
        document_type=doc.document_type,
        disease=doc.disease,
        author=doc.author,
        publication_year=doc.publication_year,
        source_organization=doc.source_organization,
        source_url=doc.source_url,
        license=doc.license,
        keywords=list(doc.keywords or []),
        description=doc.description,
        storage_path=doc.storage_path,
        file_size_bytes=doc.file_size_bytes,
        page_count=doc.page_count,
        is_ethiopian_source=doc.is_ethiopian_source,
        source_reliability=doc.source_reliability,
        upload_date=doc.upload_date,
        updated_at=doc.updated_at,
        status=doc.status,  # type: ignore[arg-type]
        chunk_count=doc.chunk_count,
        image_count=doc.image_count,
        table_count=doc.table_count,
        ocr_page_count=doc.ocr_page_count,
        embedding_count=doc.embedding_count,
        processing_time_ms=doc.processing_time_ms,
        error_message=doc.error_message,
        pdf_url=f"/api/v1/documents/{doc.id}/pdf",
    )


def _parse_keywords(raw: str) -> List[str]:
    if not raw or not raw.strip():
        return []
    stripped = raw.strip()
    if stripped.startswith("["):
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, list):
                return [str(k).strip() for k in parsed if str(k).strip()]
        except json.JSONDecodeError:
            pass
    return [part.strip() for part in stripped.split(",") if part.strip()]


@router.post("/documents/upload", response_model=DocumentResponse, status_code=201)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form(""),
    crop: str = Form("tomato"),
    document_type: str = Form("agricultural_research"),
    disease: Optional[str] = Form(None),
    author: str = Form("Unknown Author"),
    publication_year: int = Form(2024),
    source_organization: str = Form("Unknown Institution"),
    source_url: Optional[str] = Form(None),
    license: Optional[str] = Form(None),
    keywords: str = Form(""),
    description: str = Form(""),
    auto_process: bool = Form(False),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> DocumentResponse:
    file_bytes = await file.read()
    filename = file.filename or "document.pdf"
    norm_crop = normalize_crop(crop)

    file_hash = compute_sha256(file_bytes)
    existing = db.query(DocumentRecord).filter(DocumentRecord.file_hash == file_hash).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Duplicate PDF detected. Already uploaded as '{existing.title}' (id={existing.id}).",
        )

    doc_id = f"doc-{norm_crop}-{uuid.uuid4().hex[:8]}"
    try:
        stored = store_original_pdf(file_bytes, filename, doc_id, norm_crop, document_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    resolved_title = title.strip() or stored.pdf_metadata.get("title") or Path(stored.filename).stem.replace("_", " ").replace("-", " ")
    resolved_author = author.strip() if author.strip() and author != "Unknown Author" else (stored.pdf_metadata.get("author") or "Unknown Author")
    kw_list = _parse_keywords(keywords)
    is_eth = detect_ethiopian_source(resolved_title, resolved_author, source_organization, source_url, description, " ".join(kw_list))

    record = DocumentRecord(
        id=doc_id,
        title=resolved_title,
        filename=stored.filename,
        file_hash=stored.file_hash,
        storage_path=stored.relative_path,
        file_size_bytes=stored.file_size_bytes,
        crop=norm_crop,
        document_type=document_type,
        disease=disease.strip() if disease and disease.strip() else None,
        author=resolved_author,
        publication_year=publication_year,
        source_organization=source_organization.strip() or "Unknown Institution",
        source_url=source_url.strip() if source_url and source_url.strip() else None,
        license=license.strip() if license and license.strip() else None,
        keywords=kw_list,
        description=description.strip(),
        is_ethiopian_source=is_eth,
        source_reliability=0.9 if is_eth else 0.8,
        page_count=stored.page_count,
        status="UPLOADED",
        current_stage="uploaded",
        progress_percent=10,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    if auto_process:
        background_tasks.add_task(pipeline.process_document_background, record.id)

    return _doc_to_response(record)


@router.post("/documents/bulk-upload", status_code=201)
async def bulk_upload_documents(
    background_tasks: BackgroundTasks,
    files: List[UploadFile] = File(...),
    crop: str = Form("tomato"),
    document_type: str = Form("agricultural_research"),
    disease: Optional[str] = Form(None),
    author: str = Form("Unknown Author"),
    publication_year: int = Form(2024),
    source_organization: str = Form("Unknown Institution"),
    source_url: Optional[str] = Form(None),
    license: Optional[str] = Form(None),
    keywords: str = Form(""),
    description: str = Form(""),
    auto_process: bool = Form(True),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    """Upload multiple PDFs in one request, returning per-file success or error details."""
    norm_crop = normalize_crop(crop)
    kw_list = _parse_keywords(keywords)
    uploaded: List[DocumentResponse] = []
    errors: List[dict] = []

    for f in files:
        filename = f.filename or "document.pdf"
        try:
            file_bytes = await f.read()
            file_hash = compute_sha256(file_bytes)
            existing = db.query(DocumentRecord).filter(DocumentRecord.file_hash == file_hash).first()
            if existing:
                errors.append({"filename": filename, "error": f"Duplicate of '{existing.title}' (id={existing.id})"})
                continue

            doc_id = f"doc-{norm_crop}-{uuid.uuid4().hex[:8]}"
            stored = store_original_pdf(file_bytes, filename, doc_id, norm_crop, document_type)
            resolved_title = stored.pdf_metadata.get("title") or Path(stored.filename).stem.replace("_", " ").replace("-", " ")
            resolved_author = author.strip() if author.strip() and author != "Unknown Author" else (stored.pdf_metadata.get("author") or "Unknown Author")
            is_eth = detect_ethiopian_source(resolved_title, resolved_author, source_organization, source_url, description, " ".join(kw_list))

            record = DocumentRecord(
                id=doc_id,
                title=resolved_title,
                filename=stored.filename,
                file_hash=stored.file_hash,
                storage_path=stored.relative_path,
                file_size_bytes=stored.file_size_bytes,
                crop=norm_crop,
                document_type=document_type,
                disease=disease.strip() if disease and disease.strip() else None,
                author=resolved_author,
                publication_year=publication_year,
                source_organization=source_organization.strip() or "Unknown Institution",
                source_url=source_url.strip() if source_url and source_url.strip() else None,
                license=license.strip() if license and license.strip() else None,
                keywords=kw_list,
                description=description.strip(),
                is_ethiopian_source=is_eth,
                source_reliability=0.9 if is_eth else 0.8,
                page_count=stored.page_count,
                status="UPLOADED",
                current_stage="uploaded",
                progress_percent=10,
            )
            db.add(record)
            db.commit()
            db.refresh(record)
            if auto_process:
                background_tasks.add_task(pipeline.process_document_background, record.id)
            uploaded.append(_doc_to_response(record))
        except Exception as exc:
            db.rollback()
            errors.append({"filename": filename, "error": str(exc)})

    return {"uploaded": [u.model_dump(mode="json") for u in uploaded], "errors": errors}


@router.get("/documents", response_model=List[DocumentResponse])
def list_documents(
    search: Optional[str] = Query(None),
    crop: Optional[str] = Query(None),
    document_type: Optional[str] = Query(None),
    disease: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    sort_by: str = Query("upload_date_desc"),
    db: Session = Depends(get_db),
) -> List[DocumentResponse]:
    query = db.query(DocumentRecord)
    if crop and crop.lower() != "all":
        query = query.filter(DocumentRecord.crop == normalize_crop(crop))
    if document_type and document_type.lower() != "all":
        query = query.filter(DocumentRecord.document_type == document_type)
    if disease:
        query = query.filter(DocumentRecord.disease.ilike(f"%{disease.strip()}%"))
    if status and status.upper() != "ALL":
        query = query.filter(DocumentRecord.status == status.upper())

    if sort_by == "upload_date_asc":
        query = query.order_by(DocumentRecord.upload_date.asc())
    elif sort_by == "title_asc":
        query = query.order_by(DocumentRecord.title.asc())
    elif sort_by == "title_desc":
        query = query.order_by(DocumentRecord.title.desc())
    else:
        query = query.order_by(DocumentRecord.upload_date.desc())

    rows = query.all()
    if search and search.strip():
        needle = search.strip().lower()
        rows = [
            r
            for r in rows
            if needle in r.title.lower()
            or needle in r.filename.lower()
            or needle in r.author.lower()
            or any(needle in str(k).lower() for k in (r.keywords or []))
        ]
    return [_doc_to_response(r) for r in rows]


@router.get("/documents/{document_id}", response_model=DocumentResponse)
def get_document(document_id: str, db: Session = Depends(get_db)) -> DocumentResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    return _doc_to_response(doc)


@router.patch("/documents/{document_id}", response_model=DocumentResponse)
def update_document_metadata(
    document_id: str,
    payload: DocumentUpdateRequest,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> DocumentResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")

    data = payload.model_dump(exclude_unset=True)
    if "crop" in data and data["crop"]:
        data["crop"] = normalize_crop(data["crop"])
    for key, value in data.items():
        setattr(doc, key, value)
    doc.updated_at = datetime.now(timezone.utc)

    # Keep relational chunk/image metadata AND vector store metadata synchronized
    vec_updates: dict = {}
    for field in ("crop", "disease", "document_type", "source_url", "is_ethiopian_source"):
        if field in data:
            vec_updates[field] = data[field]
    if vec_updates:
        if "crop" in vec_updates:
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"crop": vec_updates["crop"]})
            db.query(ExtractedImageRecord).filter(ExtractedImageRecord.document_id == document_id).update({"crop": vec_updates["crop"]})
        if "disease" in vec_updates:
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"disease": vec_updates["disease"]})
        if "document_type" in vec_updates:
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"document_type": vec_updates["document_type"]})
        if "source_url" in vec_updates:
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"source_url": vec_updates["source_url"]})
        if "is_ethiopian_source" in vec_updates:
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == document_id).update({"is_ethiopian_source": vec_updates["is_ethiopian_source"]})

    db.commit()
    db.refresh(doc)
    if vec_updates:
        pipeline.vector_store.update_document_metadata(document_id, vec_updates)
        pipeline.lexical_index.invalidate()
    return _doc_to_response(doc)


@router.delete("/documents/{document_id}")
def delete_document(
    document_id: str,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")

    storage_path = doc.storage_path
    text_ids = [r[0] for r in db.query(TextChunkRecord.id).filter(TextChunkRecord.document_id == document_id).all()]
    image_ids = [r[0] for r in db.query(ExtractedImageRecord.id).filter(ExtractedImageRecord.document_id == document_id).all()]
    # Commit DB deletion first so a failed commit never orphans a doc with deleted vectors
    db.delete(doc)
    db.commit()
    pipeline.vector_store.delete_document(document_id, text_ids=text_ids, image_ids=image_ids)
    pipeline.lexical_index.invalidate()
    remove_document_files(storage_path, document_id)
    return {"deleted": True, "document_id": document_id}


@router.post("/documents/{document_id}/process", response_model=ProcessingStatusResponse)
@router.post("/documents/{document_id}/reprocess", response_model=ProcessingStatusResponse)
def process_document(
    document_id: str,
    background_tasks: BackgroundTasks,
    payload: Optional[ProcessDocumentRequest] = None,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> ProcessingStatusResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")

    opts = payload or ProcessDocumentRequest()
    if opts.run_sync:
        updated = pipeline.process_document_in_session(
            db,
            document_id,
            chunk_size=opts.chunk_size,
            chunk_overlap=opts.chunk_overlap,
        )
        return to_processing_status(updated)

    doc.status = "PROCESSING"
    doc.current_stage = "pdf_extraction"
    doc.progress_percent = 15
    doc.error_message = None
    doc.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(doc)

    background_tasks.add_task(
        pipeline.process_document_background,
        document_id,
        chunk_size=opts.chunk_size,
        chunk_overlap=opts.chunk_overlap,
    )
    return to_processing_status(doc)


@router.get("/documents/{document_id}/status", response_model=ProcessingStatusResponse)
def get_document_status(document_id: str, db: Session = Depends(get_db)) -> ProcessingStatusResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    return to_processing_status(doc)


@router.get("/documents/{document_id}/pdf")
def download_original_pdf(document_id: str, db: Session = Depends(get_db)) -> FileResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    pdf_path = Path(doc.storage_path)
    if not pdf_path.exists():
        raise HTTPException(status_code=404, detail="Original PDF file is missing on server storage.")
    return FileResponse(str(pdf_path), media_type="application/pdf", filename=doc.filename)


@router.get("/documents/{document_id}/assets", response_model=DocumentAssetsResponse)
def get_document_assets(document_id: str, db: Session = Depends(get_db)) -> DocumentAssetsResponse:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")

    pages = (
        db.query(DocumentPageRecord)
        .filter(DocumentPageRecord.document_id == document_id)
        .order_by(DocumentPageRecord.page_number.asc())
        .all()
    )
    images = (
        db.query(ExtractedImageRecord)
        .filter(ExtractedImageRecord.document_id == document_id)
        .order_by(ExtractedImageRecord.page_number.asc())
        .all()
    )
    tables = (
        db.query(ExtractedTableRecord)
        .filter(ExtractedTableRecord.document_id == document_id)
        .order_by(ExtractedTableRecord.page_number.asc())
        .all()
    )
    return DocumentAssetsResponse(
        document_id=document_id,
        pages=[
            DocumentPageResponse(
                page_number=p.page_number,
                text_content=p.text_content,
                ocr_text=p.ocr_text,
                is_ocr=p.is_ocr,
                extraction_method=p.extraction_method,
                char_count=p.char_count,
                section_titles=list(p.section_titles or []),
                figure_captions=list(p.figure_captions or []),
                rendered_page_path=p.rendered_page_path,
            )
            for p in pages
        ],
        images=[
            ExtractedImageResponse(
                id=im.id,
                document_id=im.document_id,
                original_pdf_filename=im.original_pdf_filename,
                page_number=im.page_number,
                image_path=im.image_path,
                image_url=f"/api/v1/assets/images/{im.id}",
                crop=im.crop,
                figure_number=im.figure_number,
                original_caption=im.original_caption,
                nearby_text=im.nearby_text,
                visual_observations=im.visual_observations,
                possible_disease_interpretation=im.possible_disease_interpretation,
                ai_description=im.ai_description,
                caption_status=im.caption_status,
                verified_disease_label=im.verified_disease_label,
                is_verified=im.is_verified,
                width=im.width,
                height=im.height,
                extraction_method=im.extraction_method,
            )
            for im in images
        ],
        tables=[
            ExtractedTableResponse(
                id=t.id,
                document_id=t.document_id,
                page_number=t.page_number,
                title=t.title,
                headers=list(t.headers or []),
                rows=list(t.rows or []),
                searchable_text=t.searchable_text,
                json_path=t.json_path,
                crop=t.crop,
                disease=t.disease,
            )
            for t in tables
        ],
    )


@router.get("/documents/{document_id}/chunks")
def get_document_chunks(document_id: str, db: Session = Depends(get_db)) -> list[dict]:
    chunks = (
        db.query(TextChunkRecord)
        .filter(TextChunkRecord.document_id == document_id)
        .order_by(TextChunkRecord.page_number.asc())
        .all()
    )
    return [
        {
            "chunk_id": c.id,
            "document_id": c.document_id,
            "modality": c.modality,
            "crop": c.crop,
            "disease": c.disease,
            "page_number": c.page_number,
            "section_title": c.section_title,
            "is_ocr": c.is_ocr,
            "is_ethiopian_source": c.is_ethiopian_source,
            "linked_asset_id": c.linked_asset_id,
            "text": c.text,
            "token_count": c.token_count,
        }
        for c in chunks
    ]


@router.get("/documents/{document_id}/text", response_model=List[DocumentPageResponse])
def get_document_text(document_id: str, db: Session = Depends(get_db)) -> List[DocumentPageResponse]:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    pages = (
        db.query(DocumentPageRecord)
        .filter(DocumentPageRecord.document_id == document_id)
        .order_by(DocumentPageRecord.page_number.asc())
        .all()
    )
    return [
        DocumentPageResponse(
            page_number=p.page_number,
            text_content=p.text_content,
            ocr_text=p.ocr_text,
            is_ocr=p.is_ocr,
            extraction_method=p.extraction_method,
            char_count=p.char_count,
            section_titles=list(p.section_titles or []),
            figure_captions=list(p.figure_captions or []),
            rendered_page_path=p.rendered_page_path,
        )
        for p in pages
    ]


@router.get("/documents/{document_id}/images", response_model=List[ExtractedImageResponse])
def get_document_images(document_id: str, db: Session = Depends(get_db)) -> List[ExtractedImageResponse]:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    images = (
        db.query(ExtractedImageRecord)
        .filter(ExtractedImageRecord.document_id == document_id)
        .order_by(ExtractedImageRecord.page_number.asc())
        .all()
    )
    return [
        ExtractedImageResponse(
            id=im.id,
            document_id=im.document_id,
            original_pdf_filename=im.original_pdf_filename,
            page_number=im.page_number,
            image_path=im.image_path,
            image_url=f"/api/v1/assets/images/{im.id}",
            crop=im.crop,
            figure_number=im.figure_number,
            original_caption=im.original_caption,
            nearby_text=im.nearby_text,
            visual_observations=im.visual_observations,
            possible_disease_interpretation=im.possible_disease_interpretation,
            ai_description=im.ai_description,
            caption_status=im.caption_status,
            verified_disease_label=im.verified_disease_label,
            is_verified=im.is_verified,
            width=im.width,
            height=im.height,
            extraction_method=im.extraction_method,
        )
        for im in images
    ]


@router.get("/documents/{document_id}/tables", response_model=List[ExtractedTableResponse])
def get_document_tables(document_id: str, db: Session = Depends(get_db)) -> List[ExtractedTableResponse]:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    tables = (
        db.query(ExtractedTableRecord)
        .filter(ExtractedTableRecord.document_id == document_id)
        .order_by(ExtractedTableRecord.page_number.asc())
        .all()
    )
    return [
        ExtractedTableResponse(
            id=t.id,
            document_id=t.document_id,
            page_number=t.page_number,
            title=t.title,
            headers=list(t.headers or []),
            rows=list(t.rows or []),
            searchable_text=t.searchable_text,
            json_path=t.json_path,
            crop=t.crop,
            disease=t.disease,
        )
        for t in tables
    ]


@router.get("/documents/{document_id}/logs")
def get_document_logs(document_id: str, db: Session = Depends(get_db)) -> list[dict]:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    logs = (
        db.query(ProcessingLogRecord)
        .filter(ProcessingLogRecord.document_id == document_id)
        .order_by(ProcessingLogRecord.created_at.asc())
        .all()
    )
    return [
        {
            "id": entry.id,
            "document_id": entry.document_id,
            "stage": entry.stage,
            "level": entry.level,
            "message": entry.message,
            "created_at": entry.created_at.isoformat(),
        }
        for entry in logs
    ]


@router.get("/assets/images/{image_id}")
def serve_extracted_image(image_id: str, db: Session = Depends(get_db)) -> FileResponse:
    rec = db.query(ExtractedImageRecord).filter(ExtractedImageRecord.id == image_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail=f"Image asset '{image_id}' not found.")
    img_path = Path(rec.image_path)
    if not img_path.exists():
        raise HTTPException(status_code=404, detail="Image file missing on server storage.")
    media_type = "image/png" if img_path.suffix.lower() == ".png" else "image/jpeg"
    return FileResponse(str(img_path), media_type=media_type)


@router.patch("/assets/images/{image_id}", response_model=ExtractedImageResponse)
def update_image_review(
    image_id: str,
    payload: ExtractedImageUpdateRequest,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> ExtractedImageResponse:
    rec = db.query(ExtractedImageRecord).filter(ExtractedImageRecord.id == image_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail=f"Image asset '{image_id}' not found.")
    data = payload.model_dump(exclude_unset=True)
    if "crop" in data and data["crop"]:
        data["crop"] = normalize_crop(data["crop"])
    for key, value in data.items():
        setattr(rec, key, value)
    if rec.verified_disease_label and payload.is_verified is None:
        rec.is_verified = True
        rec.caption_status = "verified"

    # Sync caption chunk + vector store metadata immediately
    cap_chunk = db.query(TextChunkRecord).filter(TextChunkRecord.id == f"{image_id}_cap").first()
    updated_caption_doc = None
    if cap_chunk:
        if rec.crop:
            cap_chunk.crop = rec.crop
        if rec.verified_disease_label:
            cap_chunk.disease = rec.verified_disease_label
            cur_dis = list(cap_chunk.diseases or [])
            if rec.verified_disease_label not in cur_dis:
                cur_dis.insert(0, rec.verified_disease_label)
            cap_chunk.diseases = cur_dis
        parts = []
        if rec.figure_number:
            parts.append(f"[{rec.figure_number}]")
        if rec.original_caption:
            parts.append(f"Original Scientific Caption: {rec.original_caption}")
        if rec.verified_disease_label:
            parts.append(f"Expert-Verified Label: {rec.verified_disease_label}")
        if parts:
            updated_caption_doc = "\n".join(parts)
            cap_chunk.text = updated_caption_doc

    db.commit()
    db.refresh(rec)

    pipeline.vector_store.update_image_metadata(
        image_id,
        {
            "crop": rec.crop,
            "disease": rec.verified_disease_label or "",
            "original_caption": (rec.original_caption or "")[:400],
            "is_verified": bool(rec.is_verified),
        },
        document_override=updated_caption_doc,
    )
    pipeline.lexical_index.invalidate()
    return ExtractedImageResponse(
        id=rec.id,
        document_id=rec.document_id,
        original_pdf_filename=rec.original_pdf_filename,
        page_number=rec.page_number,
        image_path=rec.image_path,
        image_url=f"/api/v1/assets/images/{rec.id}",
        crop=rec.crop,
        figure_number=rec.figure_number,
        original_caption=rec.original_caption,
        nearby_text=rec.nearby_text,
        visual_observations=rec.visual_observations,
        possible_disease_interpretation=rec.possible_disease_interpretation,
        ai_description=rec.ai_description,
        caption_status=rec.caption_status,
        verified_disease_label=rec.verified_disease_label,
        is_verified=rec.is_verified,
        width=rec.width,
        height=rec.height,
        extraction_method=rec.extraction_method,
    )
