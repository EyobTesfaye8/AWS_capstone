from __future__ import annotations

from datetime import datetime
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.document import DocumentResponse


class RetrievedChunk(BaseModel):
    chunk_id: str
    document_id: str
    document_title: str
    crop: str
    document_type: str
    disease: Optional[str] = None
    page_number: int
    section: str = ""
    modality: str = "text"
    score: float
    rrf_score: Optional[float] = None
    is_ocr: bool = False
    is_ethiopian_source: bool = False
    source_filename: str = ""
    source_url: Optional[str] = None
    content: str


class RetrievedImage(BaseModel):
    image_id: str
    document_id: str
    document_title: str
    crop: str
    page_number: int
    caption: str
    ai_description: str = ""
    verified_disease_label: Optional[str] = None
    is_verified: bool = False
    image_path: str
    related_text: str = ""
    score: float
    thumbnail_url: Optional[str] = None
    # Backward-compatible optional metadata for multimodal provenance
    figure_number: Optional[str] = None
    disease: Optional[str] = None
    retrieval_method: Optional[str] = None
    embedding_model: Optional[str] = None


class RagQueryResponse(BaseModel):
    query_id: str
    mode: Literal["text", "image", "multimodal"]
    question: str
    crop_filter: str = "all"
    generated_answer: str
    possible_disease: Optional[str] = None
    evidence_sufficient: bool = True
    ethiopian_evidence_count: int = 0
    international_evidence_count: int = 0
    confidence: float
    latency_ms: int
    generation_mode: str
    text_embedding_backend: str
    image_embedding_backend: str
    retrieved_chunks: List[RetrievedChunk] = Field(default_factory=list)
    retrieved_images: List[RetrievedImage] = Field(default_factory=list)
    citations: List[str] = Field(default_factory=list)
    disclaimer: str
    is_mock: bool = False
    # Rich evidence validation & retrieval diagnostics (backward-compatible optional fields)
    retrieval_strength: Optional[str] = None
    support_status: Optional[str] = None
    evidence_coverage: Optional[float] = None
    crop_compatible: bool = True
    mismatch_warning: Optional[str] = None
    reranker_backend: Optional[str] = None
    dense_hits_count: int = 0
    lexical_hits_count: int = 0
    evidence_reasons: List[str] = Field(default_factory=list)
    guardrail_warnings: List[str] = Field(default_factory=list)
    query_analysis: Optional[dict[str, Any]] = None


class SearchResponse(BaseModel):
    query: str
    backend: str
    is_fallback: bool
    results: List[RetrievedChunk | RetrievedImage | dict[str, Any]]


class CropCountItem(BaseModel):
    crop: str
    label: str
    count: int
    indexed: int


class TypeCountItem(BaseModel):
    type: str
    label: str
    count: int


class ActivityPoint(BaseModel):
    date: str
    uploaded: int
    indexed: int
    failed: int


class StatusCountItem(BaseModel):
    status: str
    label: str
    count: int


class DashboardStatisticsResponse(BaseModel):
    total_documents: int
    total_chunks: int
    total_images: int
    total_tables: int
    total_indexed_documents: int
    failed_documents: int
    total_embeddings: int
    documents_by_crop: List[CropCountItem]
    documents_by_type: List[TypeCountItem]
    processing_activity: List[ActivityPoint]
    indexing_status: List[StatusCountItem]
    recent_documents: List[DocumentResponse]


class VectorCollectionInfo(BaseModel):
    name: str
    modality: Literal["text", "image"]
    total_vectors: int
    embedding_model: str
    embedding_backend: str
    is_fallback: bool
    vector_dimensions: int
    distance_metric: Literal["cosine", "l2", "ip"]
    last_indexed_at: datetime


class VectorChunkItem(BaseModel):
    chunk_id: str
    document_id: str
    document_title: str
    collection: Literal["agricultural_text", "agricultural_images"]
    crop: str
    document_type: str
    disease: Optional[str] = None
    page_number: int
    section: str = ""
    source: str
    modality: str = "text"
    text: str
    image_caption: Optional[str] = None
    image_path: Optional[str] = None
    token_count: int = 0
    is_ocr: bool = False
    is_ethiopian_source: bool = False
    created_at: datetime


class VectorStoreStatisticsResponse(BaseModel):
    vector_store_backend: str
    is_fallback: bool
    total_text_vectors: int
    total_image_vectors: int
    indexed_document_count: int
    last_indexing_time: datetime
    chunk_config: dict[str, int]
    collections: List[VectorCollectionInfo]
    sample_chunks: List[VectorChunkItem]
    # Optional Pinecone / cloud deployment telemetry (backward-compatible)
    connected: Optional[bool] = None
    vector_counts_available: bool = True
    text_index_name: Optional[str] = None
    image_index_name: Optional[str] = None
    text_dimension: Optional[int] = None
    image_dimension: Optional[int] = None
    migration_status: Optional[dict[str, Any]] = None
    last_error: Optional[str] = None
