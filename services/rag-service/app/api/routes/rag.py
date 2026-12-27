from __future__ import annotations

import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline
from app.api.routes.documents import _doc_to_response
from app.core.config import get_settings
from app.database.session import get_db
from app.models.document import DocumentRecord, ExtractedImageRecord, TextChunkRecord
from app.schemas.rag_request import RagQueryRequest
from app.schemas.rag_response import (
    ActivityPoint,
    CropCountItem,
    DashboardStatisticsResponse,
    RagQueryResponse,
    StatusCountItem,
    TypeCountItem,
    VectorChunkItem,
    VectorCollectionInfo,
    VectorStoreStatisticsResponse,
)
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(prefix="/api/v1", tags=["rag"])

DOC_TYPE_LABELS = {
    "disease_management": "Disease Management",
    "pest_management": "Pest Management",
    "treatment": "Treatment",
    "prevention": "Prevention",
    "agricultural_research": "Agricultural Research",
    "crop_production": "Crop Production",
    "scientific_journal": "Scientific Journal",
    "extension_manual": "Extension Manual",
}


async def _save_query_image(upload: UploadFile) -> Path:
    settings = get_settings()
    settings.ensure_directories()
    data = await upload.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")
    if len(data) > settings.max_image_upload_size_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds the {settings.max_image_upload_size_mb} MB limit.",
        )
    content_type = (upload.content_type or "").lower()
    suffix = Path(upload.filename or "query.jpg").suffix.lower()
    if not (content_type.startswith("image/") or suffix in {".jpg", ".jpeg", ".png", ".webp"}):
        raise HTTPException(status_code=400, detail="Only image files (JPEG, PNG, WebP) are supported.")

    safe_ext = suffix if suffix in {".jpg", ".jpeg", ".png", ".webp"} else ".jpg"
    out_path = settings.query_uploads_dir / f"qimg_{uuid.uuid4().hex[:10]}{safe_ext}"
    out_path.write_bytes(data)
    return out_path


@router.post("/rag/query", response_model=RagQueryResponse)
def rag_text_query(
    payload: RagQueryRequest,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> RagQueryResponse:
    return pipeline.answer_query(
        db,
        mode="text",
        question=payload.question,
        crop=payload.crop,
        disease=payload.disease,
        document_id=payload.document_id,
        top_k=payload.top_k,
        include_images=payload.include_images,
        prioritize_ethiopian=payload.prioritize_ethiopian,
    )


@router.post("/rag/image-query", response_model=RagQueryResponse)
@router.post("/rag/query-image", response_model=RagQueryResponse)
async def rag_image_query(
    image: UploadFile = File(...),
    question: str = Form(""),
    crop: Optional[str] = Form(None),
    disease: Optional[str] = Form(None),
    top_k: int = Form(5),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> RagQueryResponse:
    img_path = await _save_query_image(image)
    try:
        # Never inject synthetic filename text into RRF text retrieval
        return pipeline.answer_query(
            db,
            mode="image",
            question=question.strip(),
            image_path=img_path,
            crop=crop,
            disease=disease,
            top_k=max(1, min(20, top_k)),
            include_images=True,
        )
    finally:
        img_path.unlink(missing_ok=True)


@router.post("/rag/multimodal-query", response_model=RagQueryResponse)
async def rag_multimodal_query(
    question: str = Form(...),
    image: Optional[UploadFile] = File(None),
    crop: Optional[str] = Form(None),
    disease: Optional[str] = Form(None),
    top_k: int = Form(5),
    prioritize_ethiopian: bool = Form(True),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> RagQueryResponse:
    img_path: Optional[Path] = None
    if image is not None:
        img_path = await _save_query_image(image)
    try:
        return pipeline.answer_query(
            db,
            mode="multimodal" if img_path else "text",
            question=question.strip(),
            image_path=img_path,
            crop=crop,
            disease=disease,
            top_k=max(1, min(20, top_k)),
            include_images=True,
            prioritize_ethiopian=prioritize_ethiopian,
        )
    finally:
        if img_path:
            img_path.unlink(missing_ok=True)


@router.get("/dashboard/statistics", response_model=DashboardStatisticsResponse)
def get_dashboard_statistics(db: Session = Depends(get_db)) -> DashboardStatisticsResponse:
    settings = get_settings()
    docs = db.query(DocumentRecord).all()

    crop_items = []
    for c in settings.crop_list:
        matched = [d for d in docs if d.crop == c]
        crop_items.append(
            CropCountItem(
                crop=c,
                label=c.capitalize(),
                count=len(matched),
                indexed=sum(1 for d in matched if d.status == "INDEXED"),
            )
        )

    type_counts = Counter(d.document_type for d in docs)
    type_items = [
        TypeCountItem(type=t, label=DOC_TYPE_LABELS.get(t, t.replace("_", " ").title()), count=cnt)
        for t, cnt in type_counts.items()
    ]

    by_day: dict[str, dict[str, int]] = {}
    for d in docs:
        key = d.upload_date.strftime("%b %d")
        bucket = by_day.setdefault(key, {"uploaded": 0, "indexed": 0, "failed": 0})
        bucket["uploaded"] += 1
        if d.status == "INDEXED":
            bucket["indexed"] += 1
        elif d.status == "FAILED":
            bucket["failed"] += 1

    activity = [
        ActivityPoint(date=day, uploaded=v["uploaded"], indexed=v["indexed"], failed=v["failed"])
        for day, v in list(by_day.items())[-14:]
    ]

    status_items = [
        StatusCountItem(status=st, label=st.capitalize(), count=sum(1 for d in docs if d.status == st))
        for st in ("INDEXED", "PROCESSING", "UPLOADED", "FAILED")
    ]

    recent = sorted(docs, key=lambda d: d.upload_date, reverse=True)[:5]

    return DashboardStatisticsResponse(
        total_documents=len(docs),
        total_chunks=sum(d.chunk_count for d in docs),
        total_images=sum(d.image_count for d in docs),
        total_tables=sum(d.table_count for d in docs),
        total_indexed_documents=sum(1 for d in docs if d.status == "INDEXED"),
        failed_documents=sum(1 for d in docs if d.status == "FAILED"),
        total_embeddings=sum(d.embedding_count for d in docs),
        documents_by_crop=crop_items,
        documents_by_type=type_items,
        processing_activity=activity,
        indexing_status=status_items,
        recent_documents=[_doc_to_response(d) for d in recent],
    )


@router.get("/vectorstore/statistics", response_model=VectorStoreStatisticsResponse)
def get_vectorstore_statistics(
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> VectorStoreStatisticsResponse:
    settings = get_settings()
    indexed_docs = db.query(DocumentRecord).filter(DocumentRecord.status == "INDEXED").all()
    docs_by_id = {d.id: d for d in indexed_docs}
    latest_ts = max((d.updated_at for d in indexed_docs), default=datetime.now(timezone.utc))

    sample_text_rows = db.query(TextChunkRecord).order_by(TextChunkRecord.created_at.desc()).limit(20).all()
    sample_img_rows = db.query(ExtractedImageRecord).order_by(ExtractedImageRecord.created_at.desc()).limit(10).all()

    samples: list[VectorChunkItem] = []
    for c in sample_text_rows:
        parent = docs_by_id.get(c.document_id)
        samples.append(
            VectorChunkItem(
                chunk_id=c.id,
                document_id=c.document_id,
                document_title=parent.title if parent else c.source_filename,
                collection="agricultural_text",
                crop=c.crop,
                document_type=c.document_type,
                disease=c.disease,
                page_number=c.page_number,
                section=c.section_title,
                source=c.source_filename,
                modality=c.modality,
                text=c.text,
                token_count=c.token_count,
                is_ocr=c.is_ocr,
                is_ethiopian_source=c.is_ethiopian_source,
                created_at=c.created_at,
            )
        )
    for im in sample_img_rows:
        parent = docs_by_id.get(im.document_id)
        samples.append(
            VectorChunkItem(
                chunk_id=im.id,
                document_id=im.document_id,
                document_title=parent.title if parent else im.original_pdf_filename,
                collection="agricultural_images",
                crop=im.crop,
                document_type=parent.document_type if parent else "agricultural_research",
                disease=im.verified_disease_label,
                page_number=im.page_number,
                section=im.figure_number or f"Figure (Page {im.page_number})",
                source=im.original_pdf_filename,
                modality="image",
                text=im.ai_description or im.original_caption or im.nearby_text[:240],
                image_caption=im.original_caption,
                image_path=im.image_path,
                created_at=im.created_at,
            )
        )

    vs_health = pipeline.vector_store.health_info()
    raw_text_vectors = vs_health.get("text_vectors")
    raw_image_vectors = vs_health.get("image_vectors")
    counts_available = raw_text_vectors is not None and raw_image_vectors is not None
    text_vectors = int(raw_text_vectors) if raw_text_vectors is not None else 0
    image_vectors = int(raw_image_vectors) if raw_image_vectors is not None else 0

    return VectorStoreStatisticsResponse(
        vector_store_backend=pipeline.vector_store.backend_name,
        is_fallback=pipeline.vector_store.is_fallback,
        total_text_vectors=text_vectors,
        total_image_vectors=image_vectors,
        indexed_document_count=len(indexed_docs),
        last_indexing_time=latest_ts,
        chunk_config={"chunk_size": settings.chunk_size, "chunk_overlap": settings.chunk_overlap},
        collections=[
            VectorCollectionInfo(
                name=settings.text_collection_name,
                modality="text",
                total_vectors=text_vectors,
                embedding_model=pipeline.text_embedder.reported_model_name,
                embedding_backend=pipeline.text_embedder.active_backend,
                is_fallback=pipeline.text_embedder.is_fallback,
                vector_dimensions=pipeline.text_embedder.dimensions,
                distance_metric="cosine",
                last_indexed_at=latest_ts,
            ),
            VectorCollectionInfo(
                name=settings.image_collection_name,
                modality="image",
                total_vectors=image_vectors,
                embedding_model=pipeline.image_embedder.reported_model_name,
                embedding_backend=pipeline.image_embedder.active_backend,
                is_fallback=pipeline.image_embedder.is_fallback,
                vector_dimensions=pipeline.image_embedder.dimensions,
                distance_metric="cosine",
                last_indexed_at=latest_ts,
            ),
        ],
        sample_chunks=samples,
        connected=vs_health.get("connected"),
        vector_counts_available=counts_available,
        text_index_name=vs_health.get("text_index"),
        image_index_name=vs_health.get("image_index"),
        text_dimension=vs_health.get("text_dimension") or pipeline.text_embedder.dimensions,
        image_dimension=vs_health.get("image_dimension") or pipeline.image_embedder.dimensions,
        migration_status=vs_health.get("migration"),
        last_error=vs_health.get("error"),
    )
