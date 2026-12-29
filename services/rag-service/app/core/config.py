from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "FarmPrint Multimodal RAG Service"
    app_env: str = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    log_level: str = "INFO"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:3000,https://farmplantadmin.vercel.app"

    # Metadata database (PostgreSQL in prod, SQLite default for local development)
    database_url: str = "sqlite:///./storage/metadata.db"

    # Storage paths
    storage_dir: Path = Field(default=Path("storage"))
    chroma_db_dir: Path = Field(default=Path("chroma_db"))

    # Security (optional API key for admin write endpoints; leave empty in local dev)
    admin_api_key: str = ""

    # Upload limits & categories
    max_upload_size_mb: int = 50
    max_image_upload_size_mb: int = 10
    allowed_crops: str = "tomato,maize,potato,pepper,apple,bean,coffee,wheat,general"

    # Chunking defaults
    chunk_size: int = 1000
    chunk_overlap: int = 150

    # PDF extraction & OCR
    use_docling: bool = False
    ocr_provider: str = "auto"  # auto | tesseract | paddleocr | disabled
    ocr_min_chars_threshold: int = 80
    render_dpi: int = 200
    min_image_width: int = 80
    min_image_height: int = 80
    max_rendered_pages_per_doc: int = 20
    exclude_references_from_search: bool = True

    # Vector DB
    vector_store_backend: str = "auto"  # auto | pinecone | chromadb | local_numpy
    text_collection_name: str = "agricultural_text"
    image_collection_name: str = "agricultural_images"

    # Pinecone Serverless (vector storage only — configured via environment variables)
    pinecone_api_key: str = ""
    pinecone_text_index: str = "farmplant-text"
    pinecone_image_index: str = "farmplant-images"
    pinecone_text_namespace: str = "agricultural_text"
    pinecone_image_namespace: str = "agricultural_images"
    pinecone_cloud: str = "aws"
    pinecone_region: str = "us-east-1"
    pinecone_text_dimension: int = 1024
    pinecone_image_dimension: int = 768
    pinecone_batch_size: int = 50
    pinecone_auto_create: bool = False
    pinecone_migration_checkpoint_path: Path = Field(default=Path("storage/pinecone_migration_checkpoint.json"))

    # Embedding pipelines (strictly separate vector spaces)
    text_embedding_backend: str = "auto"  # auto | bge-m3 | local_fallback
    text_embedding_model: str = "BAAI/bge-m3"
    image_embedding_backend: str = "auto"  # auto | siglip | clip | local_fallback
    image_embedding_model: str = "google/siglip-base-patch16-224"

    # Hybrid retrieval (Dense + BM25 + optional Image Bridge via RRF) & Reranking
    rrf_k: int = 60
    rrf_text_weight: float = 0.55
    rrf_lexical_weight: float = 0.45
    rrf_image_weight: float = 0.35
    enable_bm25: bool = True
    reranker_backend: str = "auto"  # auto | cross-encoder | heuristic | disabled
    reranker_model: str = "BAAI/bge-reranker-base"
    ethiopian_source_boost: float = 0.05
    min_retrieval_score: float = 0.12
    min_confidence_score: float = 0.35
    max_context_tokens: int = 3000

    # External Vision-Language Model (image analysis / captioning)
    vlm_provider: str = "disabled"  # disabled | openai_compatible | ollama
    vlm_base_url: str = ""
    vlm_api_key: str = ""
    vlm_model: str = ""

    # External LLM (grounded RAG synthesis)
    llm_provider: str = "disabled"  # disabled | openai_compatible | ollama
    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]
    @property
    def crop_list(self) -> List[str]:
        return [c.strip().lower() for c in self.allowed_crops.split(",") if c.strip()]

    @property
    def original_pdfs_dir(self) -> Path:
        return self.storage_dir / "original_pdfs"

    @property
    def extracted_images_dir(self) -> Path:
        return self.storage_dir / "extracted_images"

    @property
    def rendered_pages_dir(self) -> Path:
        return self.storage_dir / "rendered_pages"

    @property
    def extracted_tables_dir(self) -> Path:
        return self.storage_dir / "extracted_tables"

    @property
    def query_uploads_dir(self) -> Path:
        return self.storage_dir / "query_uploads"

    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def max_image_upload_size_bytes(self) -> int:
        return self.max_image_upload_size_mb * 1024 * 1024

    def ensure_directories(self) -> None:
        for directory in (
            self.storage_dir,
            self.original_pdfs_dir,
            self.extracted_images_dir,
            self.rendered_pages_dir,
            self.extracted_tables_dir,
            self.query_uploads_dir,
            self.chroma_db_dir,
        ):
            directory.mkdir(parents=True, exist_ok=True)


# Normalized crop aliases (e.g., "maiz" folder name from rag/data/)
CROP_ALIASES: dict[str, str] = {
    "maiz": "maize",
    "corn": "maize",
    "tomatoes": "tomato",
    "potatoes": "potato",
    "peppers": "pepper",
    "chili": "pepper",
    "capsicum": "pepper",
    "apples": "apple",
}

DOCUMENT_TYPE_FOLDERS: dict[str, str] = {
    "disease_management": "disease",
    "pest_management": "pest",
    "treatment": "treatment",
    "prevention": "prevention",
    "agricultural_research": "research",
    "crop_production": "production",
    "scientific_journal": "journal",
    "extension_manual": "extension",
}

ETHIOPIAN_SOURCE_KEYWORDS = (
    "ethiopia",
    "ethiopian",
    "eiar",
    "ata",
    "moa",
    "ministry of agriculture ethiopia",
    "addis ababa",
    "haramaya",
    "jimma",
    "hawassa",
    "bahir dar",
    "amhara",
    "oromia",
    "snnpr",
    "tigray",
    "melkassa",
    "holeta",
    "debre zeit",
)


def normalize_crop(crop: str) -> str:
    cleaned = crop.strip().lower()
    return CROP_ALIASES.get(cleaned, cleaned)


def detect_ethiopian_source(*values: str | None) -> bool:
    combined = " ".join(v for v in values if v).lower()
    return any(keyword in combined for keyword in ETHIOPIAN_SOURCE_KEYWORDS)


def validate_runtime_config(settings: Settings | None = None) -> List[str]:
    """Return non-secret configuration warnings/issues for startup validation & /health."""
    cfg = settings or get_settings()
    warnings: List[str] = []
    backend = cfg.vector_store_backend.strip().lower()

    if backend == "pinecone" and not cfg.pinecone_api_key.strip():
        warnings.append("VECTOR_STORE_BACKEND=pinecone but PINECONE_API_KEY is not set.")
    if backend == "pinecone" and cfg.pinecone_batch_size < 1:
        warnings.append("PINECONE_BATCH_SIZE must be >= 1.")
    if cfg.app_env.lower() == "production":
        for label, value in (
            ("TEXT_EMBEDDING_MODEL", cfg.text_embedding_model),
            ("IMAGE_EMBEDDING_MODEL", cfg.image_embedding_model),
            ("RERANKER_MODEL", cfg.reranker_model),
            ("STORAGE_DIR", str(cfg.storage_dir)),
            ("CHROMA_DB_DIR", str(cfg.chroma_db_dir)),
        ):
            if ":\\" in value or ":/" in value:
                warnings.append(f"{label} uses a Windows absolute path in production configuration.")
        if backend == "local_numpy":
            warnings.append("local_numpy vector store is active in production; use pinecone for cloud deployments.")
    return warnings


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_directories()
    return settings
