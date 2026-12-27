from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DocumentRecord(Base):
    __tablename__ = "rag_documents"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    storage_path: Mapped[str] = mapped_column(String(500), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    crop: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    document_type: Mapped[str] = mapped_column(String(64), nullable=False, default="agricultural_research")
    disease: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    diseases: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    embedding_model: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)

    author: Mapped[str] = mapped_column(String(300), nullable=False, default="Unknown Author")
    publication_year: Mapped[int] = mapped_column(Integer, nullable=False, default=2024)
    source_organization: Mapped[str] = mapped_column(String(300), nullable=False, default="Unknown Institution")
    source_url: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    license: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    keywords: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")

    is_ethiopian_source: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    source_reliability: Mapped[float] = mapped_column(Float, nullable=False, default=0.8)

    page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="UPLOADED", index=True)
    current_stage: Mapped[str] = mapped_column(String(64), nullable=False, default="uploaded")
    progress_percent: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    chunk_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    image_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    table_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ocr_page_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    embedding_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processing_time_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    stage_timings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)

    upload_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    pages: Mapped[List["DocumentPageRecord"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
    images: Mapped[List["ExtractedImageRecord"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
    tables: Mapped[List["ExtractedTableRecord"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
    chunks: Mapped[List["TextChunkRecord"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
    logs: Mapped[List["ProcessingLogRecord"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )


class DocumentPageRecord(Base):
    __tablename__ = "rag_document_pages"
    __table_args__ = (UniqueConstraint("document_id", "page_number", name="uq_doc_page"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    text_content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ocr_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_ocr: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    extraction_method: Mapped[str] = mapped_column(String(32), nullable=False, default="digital")
    char_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    section_titles: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    figure_captions: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    rendered_page_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    document: Mapped[DocumentRecord] = relationship(back_populates="pages")


class ExtractedImageRecord(Base):
    __tablename__ = "rag_extracted_images"

    id: Mapped[str] = mapped_column(String(120), primary_key=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    original_pdf_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    image_path: Mapped[str] = mapped_column(String(600), nullable=False)
    crop: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    figure_number: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    original_caption: Mapped[str] = mapped_column(Text, nullable=False, default="")
    nearby_text: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # Separate unverified VLM outputs from expert-verified labels!
    visual_observations: Mapped[str] = mapped_column(Text, nullable=False, default="")
    possible_disease_interpretation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    ai_description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    caption_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending_review")
    verified_disease_label: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    width: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    height: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extraction_method: Mapped[str] = mapped_column(String(32), nullable=False, default="embedded")
    embedding_model: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped[DocumentRecord] = relationship(back_populates="images")


class ExtractedTableRecord(Base):
    __tablename__ = "rag_extracted_tables"

    id: Mapped[str] = mapped_column(String(120), primary_key=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    page_number: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    headers: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    rows: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    searchable_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    json_path: Mapped[Optional[str]] = mapped_column(String(600), nullable=True)
    crop: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    disease: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped[DocumentRecord] = relationship(back_populates="tables")


class TextChunkRecord(Base):
    __tablename__ = "rag_text_chunks"

    id: Mapped[str] = mapped_column(String(160), primary_key=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    collection: Mapped[str] = mapped_column(String(64), nullable=False, default="agricultural_text")
    modality: Mapped[str] = mapped_column(String(32), nullable=False, default="text")  # text | table | image_caption
    crop: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    disease: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    document_type: Mapped[str] = mapped_column(String(64), nullable=False, default="agricultural_research")
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    section_title: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    source_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    source_url: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    is_ocr: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_ethiopian_source: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_reference: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    diseases: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    parent_chunk_id: Mapped[Optional[str]] = mapped_column(String(160), nullable=True, index=True)
    embedding_model: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    linked_asset_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped[DocumentRecord] = relationship(back_populates="chunks")


class ProcessingLogRecord(Base):
    __tablename__ = "rag_processing_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[str] = mapped_column(
        ForeignKey("rag_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stage: Mapped[str] = mapped_column(String(64), nullable=False)
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="INFO")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped[DocumentRecord] = relationship(back_populates="logs")
