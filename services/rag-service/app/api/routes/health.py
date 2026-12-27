from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.dependencies import get_pipeline
from app.core.config import get_settings, validate_runtime_config
from app.services.rag_pipeline import RagPipelineOrchestrator

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(pipeline: RagPipelineOrchestrator = Depends(get_pipeline)) -> dict:
    settings = get_settings()
    vs_health = pipeline.vector_store.health_info()
    config_warnings = validate_runtime_config(settings)
    is_degraded = vs_health.get("backend") == "pinecone" and not vs_health.get("connected", False)
    return {
        "status": "degraded" if is_degraded else "ok",
        "service": settings.app_name,
        "environment": settings.app_env,
        "vector_store": vs_health,
        "embeddings": {
            "text_backend": pipeline.text_embedder.active_backend,
            "text_model": pipeline.text_embedder.reported_model_name,
            "text_is_fallback": pipeline.text_embedder.is_fallback,
            "image_backend": pipeline.image_embedder.active_backend,
            "image_model": pipeline.image_embedder.reported_model_name,
            "image_is_fallback": pipeline.image_embedder.is_fallback,
        },
        "ocr": {
            "provider": pipeline.ocr_service.active_provider,
            "available": pipeline.ocr_service.is_available,
        },
        "retrieval": {
            "bm25_enabled": settings.enable_bm25,
            "reranker_backend": pipeline.reranker.active_backend,
            "reranker_is_fallback": pipeline.reranker.is_fallback,
            "exclude_references": settings.exclude_references_from_search,
        },
        "vlm_configured": pipeline.caption_service.is_configured,
        "llm_provider": settings.llm_provider,
        "config_warnings": config_warnings,
    }
