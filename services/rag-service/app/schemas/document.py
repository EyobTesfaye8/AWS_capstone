from __future__ import annotations

from datetime import datetime
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field

ProcessingStatus = Literal["UPLOADED", "PROCESSING", "INDEXED", "FAILED"]

PipelineStageKey = Literal[
    "uploaded",
    "pdf_extraction",
    "text_processing",
    "image_extraction",
    "chunking",
    "embedding_generation",
    "chromadb_indexing",
    "completed",
]


class PipelineStageState(BaseModel):
    key: PipelineStageKey
    label: str
    status: Literal["pending", "active", "completed", "failed"]
    duration_ms: Optional[int] = None
    detail: Optional[str] = None


class DocumentResponse(BaseModel):
    id: str
    title: str
    filename: str
    crop: str
    document_type: str
    disease: Optional[str] = None
    author: str
    publication_year: int
    source_organization: str
    source_url: Optional[str] = None
    license: Optional[str] = None
    keywords: List[str] = Field(default_factory=list)
    description: str = ""
    storage_path: str
    file_size_bytes: int
    page_count: int
    is_ethiopian_source: bool = False
    source_reliability: float = 0.8
    upload_date: datetime
    updated_at: datetime
    status: ProcessingStatus
    chunk_count: int = 0
    image_count: int = 0
    table_count: int = 0
    ocr_page_count: int = 0
    embedding_count: int = 0
    processing_time_ms: Optional[int] = None
    error_message: Optional[str] = None
    pdf_url: Optional[str] = None


class DocumentUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=500)
    crop: Optional[str] = Field(default=None, min_length=2, max_length=64)
    document_type: Optional[str] = None
    disease: Optional[str] = None
    author: Optional[str] = None
    publication_year: Optional[int] = Field(default=None, ge=1900, le=2100)
    source_organization: Optional[str] = None
    source_url: Optional[str] = None
    license: Optional[str] = None
    keywords: Optional[List[str]] = None
    description: Optional[str] = None
    is_ethiopian_source: Optional[bool] = None
    source_reliability: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class ProcessDocumentRequest(BaseModel):
    chunk_size: Optional[int] = Field(default=None, ge=200, le=4000)
    chunk_overlap: Optional[int] = Field(default=None, ge=0, le=1000)
    run_sync: bool = False


class ProcessingStatusResponse(BaseModel):
    document_id: str
    document_title: str
    crop: str
    status: ProcessingStatus
    current_stage: PipelineStageKey
    progress_percent: int
    processing_time_ms: int
    chunk_size: int
    chunk_overlap: int
    text_embedding_model: str
    image_embedding_model: str
    error_message: Optional[str] = None
    updated_at: datetime
    stages: List[PipelineStageState]


class ExtractedImageResponse(BaseModel):
    id: str
    document_id: str
    original_pdf_filename: str
    page_number: int
    image_path: str
    image_url: Optional[str] = None
    crop: str
    figure_number: Optional[str] = None
    original_caption: str = ""
    nearby_text: str = ""
    visual_observations: str = ""
    possible_disease_interpretation: str = ""
    ai_description: str = ""
    caption_status: str
    verified_disease_label: Optional[str] = None
    is_verified: bool = False
    width: int
    height: int
    extraction_method: str


class ExtractedImageUpdateRequest(BaseModel):
    verified_disease_label: Optional[str] = None
    original_caption: Optional[str] = None
    crop: Optional[str] = None
    is_verified: Optional[bool] = None


class ExtractedTableResponse(BaseModel):
    id: str
    document_id: str
    page_number: int
    title: str
    headers: List[str]
    rows: List[List[Any]]
    searchable_text: str
    json_path: Optional[str] = None
    crop: str
    disease: Optional[str] = None


class DocumentPageResponse(BaseModel):
    page_number: int
    text_content: str
    ocr_text: Optional[str] = None
    is_ocr: bool
    extraction_method: str
    char_count: int
    section_titles: List[str]
    figure_captions: List[str]
    rendered_page_path: Optional[str] = None


class DocumentAssetsResponse(BaseModel):
    document_id: str
    pages: List[DocumentPageResponse]
    images: List[ExtractedImageResponse]
    tables: List[ExtractedTableResponse]
