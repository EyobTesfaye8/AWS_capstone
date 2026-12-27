from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline, require_admin_access
from app.api.routes.rag import get_dashboard_statistics, get_vectorstore_statistics
from app.core.config import get_settings
from app.database.session import get_db
from app.models.document import DocumentRecord, ExtractedImageRecord, TextChunkRecord
from app.schemas.rag_response import DashboardStatisticsResponse, VectorStoreStatisticsResponse
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


@router.get("/dashboard/stats", response_model=DashboardStatisticsResponse)
def admin_dashboard_stats(db: Session = Depends(get_db)) -> DashboardStatisticsResponse:
    return get_dashboard_statistics(db)


@router.get("/dashboard/crop-distribution")
def admin_crop_distribution(db: Session = Depends(get_db)) -> dict:
    stats = get_dashboard_statistics(db)
    return {"distribution": [item.model_dump() for item in stats.documents_by_crop]}


@router.get("/dashboard/processing-stats")
def admin_processing_stats(db: Session = Depends(get_db)) -> dict:
    docs = db.query(DocumentRecord).all()
    counts = Counter(d.status for d in docs)
    return {
        "total": len(docs),
        "indexed": counts.get("INDEXED", 0),
        "processing": counts.get("PROCESSING", 0),
        "uploaded": counts.get("UPLOADED", 0),
        "failed": counts.get("FAILED", 0),
        "total_tables": sum(d.table_count for d in docs),
        "total_ocr_pages": sum(d.ocr_page_count for d in docs),
    }


@router.get("/knowledge-base/stats")
def admin_knowledge_base_stats(
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> dict:
    vs: VectorStoreStatisticsResponse = get_vectorstore_statistics(db, pipeline)
    docs = db.query(DocumentRecord).all()
    crop_dist = Counter(d.crop for d in docs if d.status == "INDEXED")
    disease_dist = Counter(d.disease for d in docs if d.disease)
    verified_labels = Counter(
        im.verified_disease_label
        for im in db.query(ExtractedImageRecord)
        .filter(ExtractedImageRecord.is_verified.is_(True))
        .filter(ExtractedImageRecord.verified_disease_label.isnot(None))
        .all()
        if im.verified_disease_label
    )
    for k, v in verified_labels.items():
        disease_dist[k] += v

    payload = vs.model_dump(mode="json")
    payload["crop_distribution"] = [{"crop": k, "count": v} for k, v in sorted(crop_dist.items())]
    payload["disease_distribution"] = [{"disease": k, "count": v} for k, v in sorted(disease_dist.items())]
    payload["ocr_provider"] = pipeline.ocr_service.active_provider
    payload["ocr_available"] = pipeline.ocr_service.is_available
    payload["bm25_enabled"] = get_settings().enable_bm25
    payload["reranker_backend"] = pipeline.reranker.active_backend
    payload["reranker_is_fallback"] = pipeline.reranker.is_fallback
    payload["vlm_configured"] = pipeline.caption_service.is_configured
    payload["llm_provider"] = get_settings().llm_provider
    return payload


@router.get("/knowledge-base/status")
def admin_knowledge_base_status(
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> dict:
    docs = db.query(DocumentRecord).all()
    vs_health = pipeline.vector_store.health_info()
    return {
        "vector_store_backend": pipeline.vector_store.backend_name,
        "is_fallback": pipeline.vector_store.is_fallback,
        "connected": vs_health.get("connected"),
        "text_index_name": vs_health.get("text_index"),
        "image_index_name": vs_health.get("image_index"),
        "text_dimension": vs_health.get("text_dimension"),
        "image_dimension": vs_health.get("image_dimension"),
        "text_vectors": vs_health.get("text_vectors"),
        "image_vectors": vs_health.get("image_vectors"),
        "migration_status": vs_health.get("migration"),
        "last_error": vs_health.get("error"),
        "indexed_documents": sum(1 for d in docs if d.status == "INDEXED"),
        "processing_documents": sum(1 for d in docs if d.status == "PROCESSING"),
        "failed_documents": sum(1 for d in docs if d.status == "FAILED"),
    }


@router.post("/knowledge-base/reindex")
def admin_reindex_knowledge_base(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    docs = db.query(DocumentRecord).all()
    queued: list[str] = []
    for doc in docs:
        doc.status = "PROCESSING"
        doc.current_stage = "pdf_extraction"
        doc.progress_percent = 15
        doc.error_message = None
        queued.append(doc.id)
        background_tasks.add_task(pipeline.process_document_background, doc.id)
    db.commit()
    return {"queued_count": len(queued), "document_ids": queued}


@router.post("/knowledge-base/rebuild-embeddings")
def admin_rebuild_embeddings(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    """Re-run full indexing and embedding generation across all stored PDFs without wiping live KB upfront."""
    docs = db.query(DocumentRecord).all()
    for doc in docs:
        doc.status = "PROCESSING"
        doc.current_stage = "embedding_generation"
        doc.progress_percent = 15
        doc.error_message = None
        background_tasks.add_task(pipeline.process_document_background, doc.id)
    db.commit()
    return {
        "rebuilding_count": len(docs),
        "text_embedding_backend": pipeline.text_embedder.active_backend,
        "image_embedding_backend": pipeline.image_embedder.active_backend,
    }


@router.delete("/knowledge-base/documents/{document_id}/vectors")
def admin_remove_document_vectors(
    document_id: str,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
    _auth: None = Depends(require_admin_access),
) -> dict:
    doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    text_ids = [r[0] for r in db.query(TextChunkRecord.id).filter(TextChunkRecord.document_id == document_id).all()]
    image_ids = [r[0] for r in db.query(ExtractedImageRecord.id).filter(ExtractedImageRecord.document_id == document_id).all()]
    pipeline.vector_store.delete_document(document_id, text_ids=text_ids, image_ids=image_ids)
    doc.embedding_count = 0
    doc.status = "UPLOADED"
    doc.current_stage = "uploaded"
    doc.progress_percent = 10
    db.commit()
    return {"removed_vectors": True, "document_id": document_id}
