from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import admin, compat, documents, health, rag, search
from app.core.config import get_settings
from app.core.logging import setup_logging
from app.database.session import dispose_db, init_db


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    setup_logging(settings.log_level)
    settings.ensure_directories()
    init_db(settings.database_url)
    yield
    dispose_db()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description=(
            "Multimodal Agricultural RAG backend for Linked Farm supporting text, image, table, "
            "and OCR extraction, separate BGE-M3 and CLIP/SigLIP embedding spaces, ChromaDB "
            "vector storage, Reciprocal Rank Fusion retrieval, and grounded citations."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$" if settings.app_env == "development" else None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/", tags=["root"])
    def root() -> dict:
        return {
            "service": settings.app_name,
            "status": "running",
            "docs": "/docs",
            "health": "/health",
            "api_prefix": "/api/v1",
        }

    app.include_router(health.router)
    app.include_router(documents.router)
    app.include_router(admin.router)
    app.include_router(rag.router)
    app.include_router(search.router)
    app.include_router(compat.router)
    return app


app = create_app()
