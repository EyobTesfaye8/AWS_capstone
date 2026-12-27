from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import get_logger
from app.database.session import get_session_factory
from app.models.document import (
    DocumentPageRecord,
    DocumentRecord,
    ExtractedImageRecord,
    ExtractedTableRecord,
    ProcessingLogRecord,
    TextChunkRecord,
)
from app.schemas.document import PipelineStageKey, PipelineStageState, ProcessingStatusResponse
from app.schemas.rag_response import RagQueryResponse, RetrievedChunk, RetrievedImage
from app.services.citation_formatter import format_citations_list
from app.services.guardrails import apply_dosage_guard, validate_evidence, verify_citations
from app.services.image_captioning import ImageCaptioningService
from app.services.image_embedding import ImageEmbeddingService
from app.services.image_extractor import extract_images_from_pdf
from app.services.lexical_search import BM25LexicalIndex
from app.services.ocr_service import OcrService
from app.services.query_understanding import analyze_query
from app.services.reranker import RerankerService
from app.services.retrieval import MultimodalRetrievalService
from app.services.table_extractor import extract_tables_from_pdf
from app.services.text_chunking import (
    build_image_caption_chunks,
    build_table_chunks,
    chunk_document_text,
    estimate_tokens,
)
from app.services.text_embedding import TextEmbeddingService
from app.services.text_extractor import extract_text_from_pdf, resolve_document_title_and_origin
from app.services.vector_store import VectorStoreService

logger = get_logger(__name__)

STAGE_ORDER: List[tuple[PipelineStageKey, str]] = [
    ("uploaded", "Uploaded"),
    ("pdf_extraction", "PDF Extraction"),
    ("text_processing", "Text Processing"),
    ("image_extraction", "Image Extraction"),
    ("chunking", "Chunking"),
    ("embedding_generation", "Embedding Generation"),
    ("chromadb_indexing", "ChromaDB Indexing"),
    ("completed", "Completed"),
]

RAG_SYSTEM_PROMPT = """You are the Linked Farm Agricultural Evidence Assistant helping Ethiopian farmers and agronomists.
Follow ALL rules strictly:
1. Ground every claim strictly in the provided research evidence. Do NOT fabricate facts.
2. Distinguish Ethiopian agricultural guidance from international/foreign research explicitly.
3. NEVER invent chemical dosages, spray rates, mixing ratios, or pre-harvest intervals.
4. Never present unverified AI image descriptions as confirmed diagnoses.
5. Structure your answer clearly with:
   - Possible crop disease / issue
   - Observed symptoms
   - Supporting scientific evidence (with document title & page numbers)
   - Prevention methods
   - Management recommendations
   - Uncertainty, limitations, and Ethiopian vs. international applicability
6. If evidence is insufficient, explicitly state that the disease cannot be confidently identified and recommend consulting a local Ethiopian agricultural extension agent (Development Agent / DA)."""


def build_stage_states(doc: DocumentRecord) -> List[PipelineStageState]:
    timings: Dict[str, int] = {}
    for entry in doc.stage_timings or []:
        if isinstance(entry, dict) and entry.get("key") is not None:
            timings[str(entry["key"])] = int(entry.get("duration_ms", 0))

    current_idx = next((i for i, (k, _) in enumerate(STAGE_ORDER) if k == doc.current_stage), 0)
    states: List[PipelineStageState] = []
    for idx, (key, label) in enumerate(STAGE_ORDER):
        if doc.status == "INDEXED":
            states.append(PipelineStageState(key=key, label=label, status="completed", duration_ms=timings.get(key)))
        elif doc.status == "FAILED":
            if idx < current_idx:
                states.append(PipelineStageState(key=key, label=label, status="completed", duration_ms=timings.get(key)))
            elif idx == current_idx:
                states.append(
                    PipelineStageState(
                        key=key,
                        label=label,
                        status="failed",
                        duration_ms=timings.get(key),
                        detail=doc.error_message,
                    )
                )
            else:
                states.append(PipelineStageState(key=key, label=label, status="pending"))
        elif doc.status == "UPLOADED":
            states.append(
                PipelineStageState(
                    key=key,
                    label=label,
                    status="completed" if idx == 0 else "pending",
                    duration_ms=timings.get(key),
                )
            )
        else:
            if idx < current_idx:
                states.append(PipelineStageState(key=key, label=label, status="completed", duration_ms=timings.get(key)))
            elif idx == current_idx:
                states.append(PipelineStageState(key=key, label=label, status="active"))
            else:
                states.append(PipelineStageState(key=key, label=label, status="pending"))
    return states


def to_processing_status(doc: DocumentRecord) -> ProcessingStatusResponse:
    settings = get_settings()
    return ProcessingStatusResponse(
        document_id=doc.id,
        document_title=doc.title,
        crop=doc.crop,
        status=doc.status,  # type: ignore[arg-type]
        current_stage=doc.current_stage,  # type: ignore[arg-type]
        progress_percent=doc.progress_percent,
        processing_time_ms=doc.processing_time_ms,
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
        text_embedding_model=settings.text_embedding_model,
        image_embedding_model=settings.image_embedding_model,
        error_message=doc.error_message,
        updated_at=doc.updated_at,
        stages=build_stage_states(doc),
    )


class RagPipelineOrchestrator:
    """Coordinates the 8-stage multimodal ingestion pipeline and grounded answer generation."""

    def __init__(
        self,
        vector_store: VectorStoreService | None = None,
        text_embedder: TextEmbeddingService | None = None,
        image_embedder: ImageEmbeddingService | None = None,
        ocr_service: OcrService | None = None,
        caption_service: ImageCaptioningService | None = None,
    ) -> None:
        self.vector_store = vector_store or VectorStoreService()
        self.text_embedder = text_embedder or TextEmbeddingService()
        self.image_embedder = image_embedder or ImageEmbeddingService()
        self.ocr_service = ocr_service or OcrService()
        self.caption_service = caption_service or ImageCaptioningService()
        self.lexical_index = BM25LexicalIndex()
        self.reranker = RerankerService()
        self.retriever = MultimodalRetrievalService(
            vector_store=self.vector_store,
            text_embedder=self.text_embedder,
            image_embedder=self.image_embedder,
            lexical_index=self.lexical_index,
            reranker=self.reranker,
        )
        self._http_client = httpx.Client(timeout=httpx.Timeout(60.0, connect=10.0))

    def _log(self, db: Session, document_id: str, stage: str, message: str, level: str = "INFO") -> None:
        db.add(ProcessingLogRecord(document_id=document_id, stage=stage, level=level, message=message))

    def _set_stage(
        self,
        db: Session,
        doc: DocumentRecord,
        stage: PipelineStageKey,
        progress: int,
        stage_timings: list[dict[str, Any]],
        log_message: Optional[str] = None,
    ) -> None:
        doc.status = "PROCESSING"
        doc.current_stage = stage
        doc.progress_percent = progress
        doc.stage_timings = list(stage_timings)
        doc.updated_at = datetime.now(timezone.utc)
        if log_message:
            self._log(db, doc.id, stage, log_message)
        db.commit()

    def process_document_in_session(
        self,
        db: Session,
        document_id: str,
        *,
        chunk_size: Optional[int] = None,
        chunk_overlap: Optional[int] = None,
    ) -> DocumentRecord:
        settings = get_settings()
        doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
        if not doc:
            raise ValueError(f"Document '{document_id}' not found.")

        overall_start = time.perf_counter()
        timings: list[dict[str, Any]] = [{"key": "uploaded", "duration_ms": 0}]
        doc.error_message = None

        try:
            # Stage 2: PDF Extraction (column-ordered text + cleaned margins + tables)
            t0 = time.perf_counter()
            self._set_stage(db, doc, "pdf_extraction", 20, timings, f"Extracting text and tables from {doc.filename}.")
            extracted_pages = extract_text_from_pdf(doc.storage_path)
            doc.page_count = len(extracted_pages)
            page_texts = {p.page_number: p.cleaned_text for p in extracted_pages}
            page_captions = {p.page_number: p.figure_captions for p in extracted_pages}
            reference_pages = {p.page_number for p in extracted_pages if p.is_reference_page}

            # Re-verify title & Ethiopian source from actual body text (fixes filename override bug!)
            pdf_meta: dict[str, str] = {}
            try:
                import pymupdf as _fitz  # type: ignore[import-not-found]
            except ImportError:
                import fitz as _fitz
            try:
                with _fitz.open(doc.storage_path) as _pdf:
                    pdf_meta = {k: str(v).strip() for k, v in (_pdf.metadata or {}).items() if v}
            except Exception:
                pass
            resolved_title, is_eth_detected = resolve_document_title_and_origin(
                form_title=doc.title,
                pdf_metadata=pdf_meta,
                pages=extracted_pages,
                author=doc.author,
                source_organization=doc.source_organization,
                source_url=doc.source_url,
                description=doc.description,
                keywords=list(doc.keywords or []),
                filename=doc.filename,
            )
            doc.title = resolved_title
            if is_eth_detected and not doc.is_ethiopian_source:
                doc.is_ethiopian_source = True
                doc.source_reliability = max(doc.source_reliability, 0.9)

            extracted_tables = extract_tables_from_pdf(
                doc.storage_path,
                document_id=doc.id,
                crop=doc.crop,
                disease=doc.disease,
                page_texts=page_texts,
            )
            self._log(
                db,
                doc.id,
                "pdf_extraction",
                f"Extracted {len(extracted_pages)} pages ({len(reference_pages)} ref), {len(extracted_tables)} table(s); ethiopian={doc.is_ethiopian_source}.",
            )
            timings.append({"key": "pdf_extraction", "duration_ms": int((time.perf_counter() - t0) * 1000)})

            # Stage 3: Text Processing & OCR check
            t0 = time.perf_counter()
            self._set_stage(db, doc, "text_processing", 35, timings, "Checking text sufficiency and flagging scanned pages for OCR.")
            scanned_pages = {p.page_number for p in extracted_pages if not p.has_sufficient_text}
            if scanned_pages:
                self._log(db, doc.id, "text_processing", f"Flagged {len(scanned_pages)} low-text/scanned page(s): {sorted(scanned_pages)}.")
            timings.append({"key": "text_processing", "duration_ms": int((time.perf_counter() - t0) * 1000)})

            # Stage 4: Image Extraction (bbox caption pairing + logo filter) + OCR + optional VLM
            t0 = time.perf_counter()
            self._set_stage(db, doc, "image_extraction", 50, timings, "Extracting figures (bbox-paired), filtering logos, running OCR.")
            extracted_images, rendered_paths = extract_images_from_pdf(
                doc.storage_path,
                document_id=doc.id,
                original_filename=doc.filename,
                crop=doc.crop,
                page_texts=page_texts,
                page_captions=page_captions,
                render_visual_pages=True,
                render_scanned_pages=scanned_pages,
                reference_pages=reference_pages,
            )

            ocr_texts: dict[int, str] = {}
            ocr_count = 0
            for page_num in sorted(scanned_pages):
                r_path = rendered_paths.get(page_num)
                if not r_path:
                    continue
                ocr_res = self.ocr_service.extract_text(r_path)
                if ocr_res.used_ocr and ocr_res.text:
                    ocr_texts[page_num] = ocr_res.text
                    ocr_count += 1

            ai_desc_map: dict[str, dict[str, str]] = {}
            if self.caption_service.is_configured:
                for img_asset in extracted_images:
                    cap_res = self.caption_service.describe_image(
                        img_asset.image_path,
                        original_caption=img_asset.original_caption,
                        nearby_text=img_asset.nearby_text,
                    )
                    ai_desc_map[img_asset.image_id] = {
                        "visual_observations": cap_res.visual_observations,
                        "possible_disease_interpretation": cap_res.possible_disease_interpretation,
                        "combined_description": cap_res.combined_description,
                        "status": cap_res.status,
                    }

            timings.append({"key": "image_extraction", "duration_ms": int((time.perf_counter() - t0) * 1000)})
            self._log(
                db,
                doc.id,
                "image_extraction",
                f"Extracted {len(extracted_images)} image asset(s), rendered {len(rendered_paths)} page(s), OCR pages={ocr_count} (provider={self.ocr_service.active_provider}).",
            )

            # Stage 5: Multimodal Chunking (Text, Tables, Image Captions)
            t0 = time.perf_counter()
            self._set_stage(db, doc, "chunking", 65, timings, "Creating text, table, and image-caption chunks with metadata.")
            text_chunks = chunk_document_text(
                extracted_pages,
                document_id=doc.id,
                crop=doc.crop,
                disease=doc.disease,
                document_type=doc.document_type,
                source_filename=doc.filename,
                source_url=doc.source_url,
                is_ethiopian_source=doc.is_ethiopian_source,
                ocr_pages=ocr_texts,
                extracted_images=extracted_images,
                chunk_size=chunk_size or settings.chunk_size,
                chunk_overlap=chunk_overlap if chunk_overlap is not None else settings.chunk_overlap,
            )
            table_chunks = build_table_chunks(
                extracted_tables,
                document_type=doc.document_type,
                source_filename=doc.filename,
                source_url=doc.source_url,
                is_ethiopian_source=doc.is_ethiopian_source,
            )
            caption_chunks = build_image_caption_chunks(
                extracted_images,
                document_type=doc.document_type,
                source_filename=doc.filename,
                source_url=doc.source_url,
                is_ethiopian_source=doc.is_ethiopian_source,
                ai_descriptions=ai_desc_map,
                disease_fallback=doc.disease,
            )
            all_text_chunks = text_chunks + table_chunks + caption_chunks
            all_doc_diseases = sorted({d for c in all_text_chunks if not c.is_reference for d in (c.diseases or [])})
            doc.diseases = all_doc_diseases
            doc.embedding_model = self.text_embedder.model_identifier
            timings.append({"key": "chunking", "duration_ms": int((time.perf_counter() - t0) * 1000)})

            # Stage 6: Embedding Generation (strictly separate pipelines)
            t0 = time.perf_counter()
            self._set_stage(
                db,
                doc,
                "embedding_generation",
                80,
                timings,
                f"Generating {len(all_text_chunks)} text ({self.text_embedder.model_identifier}) and {len(extracted_images)} image ({self.image_embedder.model_identifier}) embeddings.",
            )
            text_embeddings = self.text_embedder.embed_texts([c.text for c in all_text_chunks])
            image_embeddings = self.image_embedder.embed_image_paths([im.image_path for im in extracted_images])
            timings.append({"key": "embedding_generation", "duration_ms": int((time.perf_counter() - t0) * 1000)})

            # Stage 7: Vector Store & Metadata DB Indexing (safe upsert-first replace on reprocess)
            t0 = time.perf_counter()
            self._set_stage(db, doc, "chromadb_indexing", 92, timings, f"Upserting vectors into {self.vector_store.backend_name}.")
            old_text_ids = {r[0] for r in db.query(TextChunkRecord.id).filter(TextChunkRecord.document_id == doc.id).all()}
            old_image_ids = {r[0] for r in db.query(ExtractedImageRecord.id).filter(ExtractedImageRecord.document_id == doc.id).all()}
            new_text_ids = {c.chunk_id for c in all_text_chunks}
            new_image_ids = {im.image_id for im in extracted_images}

            if all_text_chunks:
                self.vector_store.upsert_text_vectors(
                    ids=[c.chunk_id for c in all_text_chunks],
                    embeddings=text_embeddings,
                    documents=[c.text for c in all_text_chunks],
                    metadatas=[
                        {
                            "document_id": c.document_id,
                            "crop": c.crop,
                            "disease": c.disease or "",
                            "diseases": c.diseases,
                            "document_type": c.document_type,
                            "modality": c.modality,
                            "page_number": c.page_number,
                            "section_title": c.section_title,
                            "source_filename": c.source_filename,
                            "source_url": c.source_url or "",
                            "is_ocr": c.is_ocr,
                            "is_ethiopian_source": c.is_ethiopian_source,
                            "is_reference": c.is_reference,
                            "parent_chunk_id": c.parent_chunk_id or "",
                            "linked_asset_id": c.linked_asset_id or "",
                            "embedding_model": self.text_embedder.model_identifier,
                        }
                        for c in all_text_chunks
                    ],
                )

            if extracted_images:
                self.vector_store.upsert_image_vectors(
                    ids=[im.image_id for im in extracted_images],
                    embeddings=image_embeddings,
                    documents=[
                        im.original_caption or im.nearby_text[:280] or f"Page {im.page_number} image"
                        for im in extracted_images
                    ],
                    metadatas=[
                        {
                            "document_id": im.document_id,
                            "image_id": im.image_id,
                            "original_pdf_filename": im.original_pdf_filename,
                            "original_filename": im.original_pdf_filename,
                            "source_document": doc.title or im.original_pdf_filename,
                            "page_number": im.page_number,
                            "image_path": im.image_path,
                            "crop": im.crop,
                            "figure_number": im.figure_number or "",
                            "original_caption": im.original_caption[:400],
                            "caption": im.original_caption[:400],
                            "nearby_text": im.nearby_text[:600],
                            "disease": doc.disease or "",
                            "extraction_method": im.extraction_method,
                            "is_verified": False,
                            "embedding_model": self.image_embedder.model_identifier,
                            "image_embedding_model": self.image_embedder.model_identifier,
                            "embedding_dimension": len(emb),
                        }
                        for im, emb in zip(extracted_images, image_embeddings)
                    ],
                )

            # Remove only orphaned stale vector IDs AFTER new upserts succeed
            stale_text_ids = sorted(old_text_ids - new_text_ids)
            stale_image_ids = sorted(old_image_ids - new_image_ids)
            if stale_text_ids or stale_image_ids:
                self.vector_store.delete_document(
                    doc.id,
                    text_ids=stale_text_ids,
                    image_ids=stale_image_ids,
                )

            # Replace relational metadata rows atomically
            db.query(DocumentPageRecord).filter(DocumentPageRecord.document_id == doc.id).delete()
            db.query(ExtractedImageRecord).filter(ExtractedImageRecord.document_id == doc.id).delete()
            db.query(ExtractedTableRecord).filter(ExtractedTableRecord.document_id == doc.id).delete()
            db.query(TextChunkRecord).filter(TextChunkRecord.document_id == doc.id).delete()

            for p in extracted_pages:
                is_ocr_page = p.page_number in ocr_texts
                method = "hybrid" if (is_ocr_page and p.cleaned_text) else ("ocr" if is_ocr_page else "digital")
                db.add(
                    DocumentPageRecord(
                        document_id=doc.id,
                        page_number=p.page_number,
                        text_content=p.cleaned_text,
                        ocr_text=ocr_texts.get(p.page_number),
                        is_ocr=is_ocr_page,
                        extraction_method=method,
                        char_count=len(ocr_texts.get(p.page_number) or p.cleaned_text),
                        section_titles=p.sections,
                        figure_captions=p.figure_captions,
                        rendered_page_path=rendered_paths.get(p.page_number),
                    )
                )

            for im in extracted_images:
                ai_info = ai_desc_map.get(im.image_id, {})
                db.add(
                    ExtractedImageRecord(
                        id=im.image_id,
                        document_id=im.document_id,
                        original_pdf_filename=im.original_pdf_filename,
                        page_number=im.page_number,
                        image_path=im.image_path,
                        crop=im.crop,
                        figure_number=im.figure_number,
                        original_caption=im.original_caption,
                        nearby_text=im.nearby_text,
                        visual_observations=ai_info.get("visual_observations", ""),
                        possible_disease_interpretation=ai_info.get("possible_disease_interpretation", ""),
                        ai_description=ai_info.get("combined_description", ""),
                        caption_status=ai_info.get("status", "vlm_unavailable" if not self.caption_service.is_configured else "pending_review"),
                        verified_disease_label=None,
                        is_verified=False,
                        width=im.width,
                        height=im.height,
                        extraction_method=im.extraction_method,
                        embedding_model=self.image_embedder.model_identifier,
                    )
                )

            for tbl in extracted_tables:
                db.add(
                    ExtractedTableRecord(
                        id=tbl.table_id,
                        document_id=tbl.document_id,
                        page_number=tbl.page_number,
                        title=tbl.title,
                        headers=tbl.headers,
                        rows=tbl.rows,
                        searchable_text=tbl.searchable_text,
                        json_path=tbl.json_path,
                        crop=tbl.crop,
                        disease=tbl.disease,
                    )
                )

            for c in all_text_chunks:
                db.add(
                    TextChunkRecord(
                        id=c.chunk_id,
                        document_id=c.document_id,
                        collection=settings.text_collection_name,
                        modality=c.modality,
                        crop=c.crop,
                        disease=c.disease,
                        document_type=c.document_type,
                        page_number=c.page_number,
                        section_title=c.section_title,
                        source_filename=c.source_filename,
                        source_url=c.source_url,
                        is_ocr=c.is_ocr,
                        is_ethiopian_source=c.is_ethiopian_source,
                        is_reference=c.is_reference,
                        diseases=c.diseases,
                        parent_chunk_id=c.parent_chunk_id,
                        embedding_model=self.text_embedder.model_identifier,
                        linked_asset_id=c.linked_asset_id,
                        text=c.text,
                        token_count=c.token_count,
                    )
                )

            timings.append({"key": "chromadb_indexing", "duration_ms": int((time.perf_counter() - t0) * 1000)})

            # Stage 8: Completed
            doc.status = "INDEXED"
            doc.current_stage = "completed"
            doc.progress_percent = 100
            doc.chunk_count = len(all_text_chunks)
            doc.image_count = len(extracted_images)
            doc.table_count = len(extracted_tables)
            doc.ocr_page_count = ocr_count
            doc.embedding_count = len(all_text_chunks) + len(extracted_images)
            doc.processing_time_ms = int((time.perf_counter() - overall_start) * 1000)
            timings.append({"key": "completed", "duration_ms": 0})
            doc.stage_timings = timings
            doc.updated_at = datetime.now(timezone.utc)
            self._log(
                db,
                doc.id,
                "completed",
                f"Indexing complete: {doc.chunk_count} chunks, {doc.image_count} images, {doc.table_count} tables, {doc.embedding_count} embeddings in {doc.processing_time_ms} ms.",
            )
            db.commit()
            db.refresh(doc)
            self.lexical_index.invalidate()
            logger.info(
                "Indexed %s: %d chunks (%d tables), %d images, %d OCR pages in %d ms",
                doc.id,
                doc.chunk_count,
                doc.table_count,
                doc.image_count,
                doc.ocr_page_count,
                doc.processing_time_ms,
            )
            return doc

        except Exception as exc:
            logger.exception("Failed processing document %s: %s", document_id, exc)
            db.rollback()
            failed_doc = db.query(DocumentRecord).filter(DocumentRecord.id == document_id).first()
            if failed_doc:
                failed_doc.status = "FAILED"
                failed_doc.error_message = str(exc)
                failed_doc.processing_time_ms = int((time.perf_counter() - overall_start) * 1000)
                failed_doc.stage_timings = timings
                failed_doc.updated_at = datetime.now(timezone.utc)
                self._log(db, failed_doc.id, failed_doc.current_stage, f"Processing failed: {exc}", level="ERROR")
                db.commit()
                db.refresh(failed_doc)
                return failed_doc
            raise

    def process_document_background(
        self,
        document_id: str,
        *,
        chunk_size: Optional[int] = None,
        chunk_overlap: Optional[int] = None,
    ) -> None:
        session_factory = get_session_factory()
        with session_factory() as db:
            self.process_document_in_session(
                db,
                document_id,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
            )

    def _call_llm(self, prompt: str) -> Optional[str]:
        settings = get_settings()
        provider = settings.llm_provider.lower()
        if provider == "disabled":
            return None
        for attempt in range(2):
            try:
                if provider == "openai_compatible" and settings.llm_base_url and settings.llm_api_key and settings.llm_model:
                    headers = {
                        "Authorization": f"Bearer {settings.llm_api_key}",
                        "Content-Type": "application/json",
                    }
                    payload = {
                        "model": settings.llm_model,
                        "messages": [
                            {"role": "system", "content": RAG_SYSTEM_PROMPT},
                            {"role": "user", "content": prompt},
                        ],
                        "temperature": 0.1,
                        "max_tokens": 900,
                    }
                    resp = self._http_client.post(
                        f"{settings.llm_base_url.rstrip('/')}/chat/completions",
                        headers=headers,
                        json=payload,
                    )
                    resp.raise_for_status()
                    return str(resp.json()["choices"][0]["message"]["content"]).strip()

                if provider == "ollama" and settings.llm_base_url and settings.llm_model:
                    payload = {
                        "model": settings.llm_model,
                        "prompt": f"{RAG_SYSTEM_PROMPT}\n\n{prompt}",
                        "stream": False,
                        "options": {"temperature": 0.1, "num_predict": 900},
                    }
                    resp = self._http_client.post(f"{settings.llm_base_url.rstrip('/')}/api/generate", json=payload)
                    resp.raise_for_status()
                    return str(resp.json().get("response", "")).strip()
                return None
            except Exception as exc:
                if attempt == 0:
                    continue
                logger.warning("LLM synthesis failed (%s); returning extractive evidence response.", exc)
        return None

    def _build_bounded_context(
        self,
        db: Session,
        chunks: List[RetrievedChunk],
        images: List[RetrievedImage],
        *,
        max_tokens: int,
    ) -> tuple[str, str]:
        """Build deduplicated, token-budgeted LLM context including parent expansion & matched figure captions."""
        blocks: List[str] = []
        raw_evidence_parts: List[str] = []
        used_tokens = 0

        # Optionally look up parent context snippets for top-2 hits
        parent_map: dict[str, str] = {}
        top_chunk_ids = [c.chunk_id for c in chunks[:2]]
        if top_chunk_ids:
            rows = db.query(TextChunkRecord).filter(TextChunkRecord.id.in_(top_chunk_ids)).all()
            parent_ids = list({r.parent_chunk_id for r in rows if r.parent_chunk_id})
            if parent_ids:
                siblings = (
                    db.query(TextChunkRecord)
                    .filter(TextChunkRecord.parent_chunk_id.in_(parent_ids))
                    .filter(TextChunkRecord.is_reference.is_(False))
                    .all()
                )
                grouped: dict[str, list[TextChunkRecord]] = {}
                for s in siblings:
                    grouped.setdefault(s.parent_chunk_id or "", []).append(s)
                for r in rows:
                    if r.parent_chunk_id and r.parent_chunk_id in grouped:
                        ordered = sorted(grouped[r.parent_chunk_id], key=lambda x: x.id)
                        joined = "\n".join(x.text for x in ordered)
                        if len(joined) <= 2200:
                            parent_map[r.id] = joined

        for i, c in enumerate(chunks):
            body = parent_map.get(c.chunk_id, c.content) if i < 2 else c.content
            header = (
                f"[{i + 1}] ({'Ethiopian Guidance' if c.is_ethiopian_source else 'International Research'}, "
                f"{c.modality}, {c.document_title}"
                f"{f' — {c.section}' if c.section else ''}, p. {c.page_number})"
            )
            block = f"{header}\n{body}"
            tok = estimate_tokens(block)
            if blocks and used_tokens + tok > max_tokens:
                # Try compact child content if expanded parent overflowed budget
                compact = f"{header}\n{c.content}"
                compact_tok = estimate_tokens(compact)
                if used_tokens + compact_tok > max_tokens:
                    break
                block = compact
                tok = compact_tok
            blocks.append(block)
            raw_evidence_parts.append(body)
            used_tokens += tok

        # Include matched PDF figures & verified labels in LLM prompt context
        if images and used_tokens < max_tokens - 120:
            fig_lines: List[str] = ["Related Figures (treat AI captions as unverified unless expert-verified):"]
            for im in images[:3]:
                status = f"Expert-Verified Label: {im.verified_disease_label}" if (im.is_verified and im.verified_disease_label) else "Unverified Figure"
                cap = im.caption or "No caption"
                ai = f" | AI obs: {im.ai_description[:200]}" if im.ai_description else ""
                fig_lines.append(f"- {im.document_title}, p. {im.page_number} [{status}]: {cap}{ai}")
            fig_block = "\n".join(fig_lines)
            if used_tokens + estimate_tokens(fig_block) <= max_tokens:
                blocks.append(fig_block)
                raw_evidence_parts.append(fig_block)

        return ("\n\n".join(blocks) if blocks else "None"), "\n".join(raw_evidence_parts)

    @staticmethod
    def _truncate_on_sentence(text: str, limit: int = 520) -> str:
        cleaned = text.strip()
        if len(cleaned) <= limit:
            return cleaned
        window = cleaned[:limit]
        stop = max(window.rfind(". "), window.rfind(";\n"), window.rfind("\n"))
        if stop >= limit // 2:
            return window[: stop + 1].strip()
        return window.rstrip() + "..."

    def _build_extractive_answer(
        self,
        question: str,
        chunks: List[RetrievedChunk],
        images: List[RetrievedImage],
        visual_observations: str,
        evidence_sufficient: bool,
        *,
        mismatch_warning: Optional[str] = None,
        reasons: Optional[List[str]] = None,
    ) -> str:
        if mismatch_warning:
            return (
                "**Crop Filter Mismatch**\n"
                f"{mismatch_warning}\n\n"
                "**Next Steps:**\n"
                "- Switch the crop filter to **All Crops** or the matching host crop and rerun the query.\n"
                "- Confirm the affected crop with a local agricultural extension agent (Development Agent / DA)."
            )
        if not evidence_sufficient or not chunks:
            detail_lines = "\n".join(f"- {r}" for r in (reasons or []))
            details_block = f"\n\n**Diagnostics:**\n{detail_lines}" if detail_lines else ""
            return (
                "**Insufficient Evidence**\n"
                "The retrieved knowledge base evidence is not strong enough to confidently identify a crop disease "
                "or recommend management steps for this query."
                f"{details_block}\n\n"
                "**Next Steps:**\n"
                "- Upload additional verified Ethiopian or international extension guides for this crop.\n"
                "- Consult a local agricultural extension agent (Development Agent / DA) with a clear photo or plant sample."
            )

        eth_chunks = [c for c in chunks if c.is_ethiopian_source]
        intl_chunks = [c for c in chunks if not c.is_ethiopian_source]
        top_excerpts = "\n".join(
            f"- [{'Ethiopian' if c.is_ethiopian_source else 'International'} · {c.document_title}"
            f"{f' — {c.section}' if c.section else ''}, p. {c.page_number}]: "
            f"{self._truncate_on_sentence(c.content, 520)}"
            for c in chunks[:3]
        )

        lines = [
            f"**Query:** {question}",
            "",
            "**Supporting Scientific Evidence (Extractive Mode — no LLM configured):**",
            top_excerpts,
        ]
        if visual_observations:
            lines.extend(["", "**Unverified Image Observations (requires agronomic review):**", visual_observations])
        if images:
            lines.extend(
                [
                    "",
                    "**Related Research Figures:**",
                    "\n".join(f"- {im.document_title}, p. {im.page_number}: {im.caption}" for im in images[:3]),
                ]
            )
        lines.extend(
            [
                "",
                "**Regional Evidence Breakdown:**",
                f"- Ethiopian guidance sources: {len(eth_chunks)}",
                f"- International research sources: {len(intl_chunks)}",
                "",
                "**Uncertainty & Safety Note:**",
                "This response summarizes retrieved excerpts without generating new chemical dosages, spray intervals, "
                "or treatment prescriptions. Confirm all field interventions with local Ethiopian extension guidance.",
            ]
        )
        return "\n".join(lines)

    def answer_query(
        self,
        db: Session,
        *,
        mode: str,
        question: str,
        image_path: Optional[Path | str] = None,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        top_k: int = 5,
        include_images: bool = True,
        prioritize_ethiopian: bool = True,
    ) -> RagQueryResponse:
        settings = get_settings()
        t0 = time.perf_counter()

        clean_q = (question or "").strip()
        qa = analyze_query(clean_q, crop)

        visual_obs = ""
        if image_path is not None and self.caption_service.is_configured:
            vlm_res = self.caption_service.describe_image(image_path)
            visual_obs = vlm_res.combined_description

        want_images = include_images or mode in {"image", "multimodal"}

        # If crop filter strictly contradicts the query (e.g. 'late blight' + 'maize'), avoid returning bogus chunks
        if qa.crop_mismatch and mode == "text":
            chunks: List[RetrievedChunk] = []
            images: List[RetrievedImage] = []
            hit_counts = {"dense_hits": 0, "lexical_hits": 0, "image_hits": 0}
        else:
            chunks, images, hit_counts = self.retriever.hybrid_retrieve(
                db,
                question=clean_q if mode in {"text", "multimodal"} else (clean_q or None),
                image_path=image_path if mode in {"image", "multimodal"} else None,
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=top_k,
                prioritize_ethiopian=prioritize_ethiopian,
                visual_observations=visual_obs,
                include_images=want_images,
                query_analysis=qa,
            )

        validation = validate_evidence(
            qa,
            chunks,
            min_confidence_score=settings.min_confidence_score,
        )
        evidence_sufficient = validation.evidence_sufficient
        max_score = max((c.score for c in chunks), default=0.0)

        eth_count = sum(1 for c in chunks if c.is_ethiopian_source)
        intl_count = len(chunks) - eth_count
        # Suppress misleading citations when evidence failed validation or crop mismatched
        citations = format_citations_list(chunks, images) if evidence_sufficient else []

        guardrail_warnings: List[str] = []
        context_text, raw_evidence_text = self._build_bounded_context(
            db,
            chunks,
            images,
            max_tokens=settings.max_context_tokens,
        )
        prompt = (
            f"Farmer/Admin Question: {clean_q or 'Analyze the uploaded plant image.'}\n"
            f"Detected Intent: {qa.intent} | Language: {qa.language}\n"
            f"Image Analysis (Unverified): {visual_obs or 'None provided'}\n\n"
            f"Retrieved Evidence:\n{context_text}"
        )

        llm_answer = self._call_llm(prompt) if evidence_sufficient else None
        if llm_answer:
            answer, dosage_warnings = apply_dosage_guard(llm_answer, raw_evidence_text)
            cit_warnings = verify_citations(answer, chunks, images)
            guardrail_warnings.extend(dosage_warnings + cit_warnings)
            generation_mode = f"llm-{settings.llm_provider}"
        else:
            answer = self._build_extractive_answer(
                clean_q or "Uploaded plant image visual search",
                chunks,
                images,
                visual_obs,
                evidence_sufficient,
                mismatch_warning=qa.mismatch_warning if not validation.crop_compatible else None,
                reasons=validation.reasons,
            )
            generation_mode = "extractive-no-llm"

        possible_disease = next((c.disease for c in chunks if c.disease), None) or (
            qa.detected_diseases[0] if evidence_sufficient and qa.detected_diseases else None
        )
        latency_ms = int((time.perf_counter() - t0) * 1000)
        actual_mode: Any = mode if mode in {"text", "image", "multimodal"} else "text"

        return RagQueryResponse(
            query_id=f"q-{uuid.uuid4().hex[:10]}",
            mode=actual_mode,
            question=clean_q,
            crop_filter=crop or "all",
            generated_answer=answer,
            possible_disease=possible_disease,
            evidence_sufficient=evidence_sufficient,
            ethiopian_evidence_count=eth_count,
            international_evidence_count=intl_count,
            confidence=round(max_score, 2) if chunks else 0.0,
            latency_ms=latency_ms,
            generation_mode=generation_mode,
            text_embedding_backend=self.text_embedder.reported_model_name,
            image_embedding_backend=self.image_embedder.reported_model_name,
            retrieved_chunks=chunks,
            retrieved_images=images,
            citations=citations,
            disclaimer=(
                "Evidence-grounded decision support only. Never treat AI image descriptions as verified diagnoses "
                "or invent chemical dosages. Confirm treatments with local Ethiopian agricultural extension agents."
            ),
            is_mock=False,
            retrieval_strength=validation.retrieval_strength,
            support_status=validation.support_status,
            evidence_coverage=validation.evidence_coverage,
            crop_compatible=validation.crop_compatible,
            mismatch_warning=qa.mismatch_warning,
            reranker_backend=self.reranker.active_backend,
            dense_hits_count=hit_counts["dense_hits"],
            lexical_hits_count=hit_counts["lexical_hits"],
            evidence_reasons=validation.reasons,
            guardrail_warnings=guardrail_warnings,
            query_analysis=qa.to_dict(),
        )
