from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

from app.api.dependencies import get_pipeline
from app.api.routes.rag import _save_query_image
from app.core.config import get_settings
from app.database.session import get_db
from app.models.document import DocumentRecord, ExtractedImageRecord
from app.schemas.rag_request import TextSearchRequest
from app.schemas.rag_response import SearchResponse
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(prefix="/api/v1", tags=["search"])


@router.post("/search/text", response_model=SearchResponse)
def search_text_chunks(
    payload: TextSearchRequest,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> SearchResponse:
    hits = pipeline.retriever.search_text(
        db,
        payload.query,
        crop=payload.crop,
        disease=payload.disease,
        document_id=payload.document_id,
        modality=payload.modality,
        top_k=payload.top_k,
    )
    return SearchResponse(
        query=payload.query,
        backend=pipeline.text_embedder.active_backend,
        is_fallback=pipeline.text_embedder.is_fallback,
        results=hits,
    )


@router.post("/search/text-to-image", response_model=SearchResponse)
def search_images_by_text_route(
    payload: TextSearchRequest,
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> SearchResponse:
    hits = pipeline.retriever.search_images_by_text(
        db,
        payload.query,
        crop=payload.crop,
        disease=payload.disease,
        document_id=payload.document_id,
        top_k=payload.top_k,
    )
    return SearchResponse(
        query=payload.query,
        backend=pipeline.image_embedder.active_backend,
        is_fallback=pipeline.image_embedder.is_fallback,
        results=hits,
    )


@router.post("/search/image", response_model=SearchResponse)
async def search_similar_images(
    image: UploadFile = File(...),
    crop: Optional[str] = Form(None),
    disease: Optional[str] = Form(None),
    document_id: Optional[str] = Form(None),
    top_k: int = Form(5),
    db: Session = Depends(get_db),
    pipeline: RagPipelineOrchestrator = Depends(get_pipeline),
) -> SearchResponse:
    img_path = await _save_query_image(image)
    try:
        hits = pipeline.retriever.search_images(
            db,
            img_path,
            crop=crop,
            disease=disease,
            document_id=document_id,
            top_k=max(1, min(20, top_k)),
        )
        return SearchResponse(
            query=image.filename or "uploaded_image",
            backend=pipeline.image_embedder.active_backend,
            is_fallback=pipeline.image_embedder.is_fallback,
            results=hits,
        )
    finally:
        img_path.unlink(missing_ok=True)


@router.get("/crops")
def list_crops(db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    docs = db.query(DocumentRecord).all()
    items = []
    for c in settings.crop_list:
        matched = [d for d in docs if d.crop == c]
        items.append(
            {
                "crop": c,
                "label": c.capitalize(),
                "document_count": len(matched),
                "indexed_count": sum(1 for d in matched if d.status == "INDEXED"),
            }
        )
    return {"crops": items}


@router.get("/diseases")
def list_diseases(db: Session = Depends(get_db)) -> dict:
    doc_diseases = {
        d.disease.strip()
        for d in db.query(DocumentRecord).filter(DocumentRecord.disease.isnot(None)).all()
        if d.disease and d.disease.strip()
    }
    verified_img_diseases = {
        im.verified_disease_label.strip()
        for im in db.query(ExtractedImageRecord)
        .filter(ExtractedImageRecord.is_verified.is_(True))
        .filter(ExtractedImageRecord.verified_disease_label.isnot(None))
        .all()
        if im.verified_disease_label and im.verified_disease_label.strip()
    }
    return {
        "diseases": sorted(doc_diseases | verified_img_diseases),
        "verified_image_labels": sorted(verified_img_diseases),
    }
