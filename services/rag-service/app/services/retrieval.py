from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings, normalize_crop
from app.models.document import DocumentRecord, ExtractedImageRecord
from app.schemas.rag_response import RetrievedChunk, RetrievedImage
from app.services.image_embedding import ImageEmbeddingService
from app.services.text_embedding import TextEmbeddingService
from app.services.vector_store import VectorSearchHit, VectorStoreService


class MultimodalRetrievalService:
    """
    Performs text, image, and hybrid retrieval using Reciprocal Rank Fusion (RRF).
    Crucially, raw cosine similarity scores from BGE-M3 (text space) and CLIP/SigLIP (image space)
    are NEVER added directly together.
    """

    def __init__(
        self,
        vector_store: VectorStoreService,
        text_embedder: TextEmbeddingService,
        image_embedder: ImageEmbeddingService,
    ) -> None:
        self.vector_store = vector_store
        self.text_embedder = text_embedder
        self.image_embedder = image_embedder

    def _hit_to_chunk(self, hit: VectorSearchHit, docs_by_id: Dict[str, DocumentRecord]) -> RetrievedChunk:
        meta = hit.metadata
        doc_id = str(meta.get("document_id", ""))
        doc = docs_by_id.get(doc_id)
        return RetrievedChunk(
            chunk_id=hit.id,
            document_id=doc_id,
            document_title=doc.title if doc else str(meta.get("source_filename", "Unknown Document")),
            crop=str(meta.get("crop", doc.crop if doc else "unknown")),
            document_type=str(meta.get("document_type", doc.document_type if doc else "agricultural_research")),
            disease=str(meta["disease"]) if meta.get("disease") else (doc.disease if doc else None),
            page_number=int(meta.get("page_number", 1)),
            section=str(meta.get("section_title", "")),
            modality=str(meta.get("modality", "text")),
            score=hit.score,
            is_ocr=bool(meta.get("is_ocr", False)),
            is_ethiopian_source=bool(meta.get("is_ethiopian_source", doc.is_ethiopian_source if doc else False)),
            source_filename=str(meta.get("source_filename", doc.filename if doc else "")),
            source_url=str(meta["source_url"]) if meta.get("source_url") else (doc.source_url if doc else None),
            content=hit.document,
        )

    def _hit_to_image(
        self,
        hit: VectorSearchHit,
        images_by_id: Dict[str, ExtractedImageRecord],
        docs_by_id: Dict[str, DocumentRecord],
    ) -> RetrievedImage:
        meta = hit.metadata
        doc_id = str(meta.get("document_id", ""))
        doc = docs_by_id.get(doc_id)
        rec = images_by_id.get(hit.id)
        return RetrievedImage(
            image_id=hit.id,
            document_id=doc_id,
            document_title=doc.title if doc else str(meta.get("original_pdf_filename", "Unknown Document")),
            crop=str(meta.get("crop", doc.crop if doc else "unknown")),
            page_number=int(meta.get("page_number", rec.page_number if rec else 1)),
            caption=(rec.original_caption if rec else str(meta.get("original_caption", ""))) or "No caption available",
            ai_description=rec.ai_description if rec else "",
            verified_disease_label=rec.verified_disease_label if rec else None,
            is_verified=bool(rec.is_verified) if rec else False,
            image_path=rec.image_path if rec else str(meta.get("image_path", "")),
            related_text=(rec.nearby_text[:280] if rec else hit.document[:280]),
            score=hit.score,
            thumbnail_url=f"/api/v1/assets/images/{hit.id}",
        )

    def _load_lookups(self, db: Session, doc_ids: set[str], img_ids: set[str]) -> tuple[Dict[str, DocumentRecord], Dict[str, ExtractedImageRecord]]:
        docs_by_id: Dict[str, DocumentRecord] = {}
        images_by_id: Dict[str, ExtractedImageRecord] = {}
        if doc_ids:
            for d in db.query(DocumentRecord).filter(DocumentRecord.id.in_(list(doc_ids))).all():
                docs_by_id[d.id] = d
        if img_ids:
            for im in db.query(ExtractedImageRecord).filter(ExtractedImageRecord.id.in_(list(img_ids))).all():
                images_by_id[im.id] = im
        return docs_by_id, images_by_id

    def search_text(
        self,
        db: Session,
        query: str,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        modality: Optional[str] = None,
        top_k: int = 5,
        prioritize_ethiopian: bool = True,
    ) -> List[RetrievedChunk]:
        settings = get_settings()
        norm_crop = normalize_crop(crop) if crop and crop.lower() != "all" else None
        q_emb = self.text_embedder.embed_query(query)
        raw_hits = self.vector_store.search_text(
            q_emb,
            top_k=max(top_k * 2, top_k),
            crop=norm_crop,
            disease=disease,
            document_id=document_id,
            modality=modality,
        )
        doc_ids = {str(h.metadata.get("document_id", "")) for h in raw_hits}
        docs_by_id, _ = self._load_lookups(db, doc_ids, set())

        chunks = [self._hit_to_chunk(h, docs_by_id) for h in raw_hits]
        if prioritize_ethiopian:
            # Apply gentle ranking preference for Ethiopian research & reliable institutions
            def _rank_key(c: RetrievedChunk) -> float:
                doc = docs_by_id.get(c.document_id)
                rel = doc.source_reliability if doc else 0.8
                eth_bonus = settings.ethiopian_source_boost if c.is_ethiopian_source else 0.0
                return c.score * (0.85 + 0.15 * rel) + eth_bonus

            chunks.sort(key=_rank_key, reverse=True)
        return chunks[:top_k]

    def search_images(
        self,
        db: Session,
        image_path: Path | str,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        top_k: int = 5,
    ) -> List[RetrievedImage]:
        norm_crop = normalize_crop(crop) if crop and crop.lower() != "all" else None
        img_emb = self.image_embedder.embed_image_path(image_path)
        hits = self.vector_store.search_images(
            img_emb,
            top_k=top_k,
            crop=norm_crop,
            disease=disease,
            document_id=document_id,
        )
        doc_ids = {str(h.metadata.get("document_id", "")) for h in hits}
        img_ids = {h.id for h in hits}
        docs_by_id, images_by_id = self._load_lookups(db, doc_ids, img_ids)
        return [self._hit_to_image(h, images_by_id, docs_by_id) for h in hits]

    def find_related_images_for_chunks(
        self,
        db: Session,
        chunks: List[RetrievedChunk],
        *,
        top_k: int = 3,
    ) -> List[RetrievedImage]:
        if not chunks:
            return []
        doc_ids = list({c.document_id for c in chunks})
        target_pages = {(c.document_id, c.page_number) for c in chunks}
        candidates = (
            db.query(ExtractedImageRecord)
            .filter(ExtractedImageRecord.document_id.in_(doc_ids))
            .all()
        )
        docs_by_id = {
            d.id: d
            for d in db.query(DocumentRecord).filter(DocumentRecord.id.in_(doc_ids)).all()
        }
        # Prefer images on the exact cited pages first
        candidates.sort(key=lambda im: (0 if (im.document_id, im.page_number) in target_pages else 1, im.page_number))
        results: List[RetrievedImage] = []
        for im in candidates[:top_k]:
            doc = docs_by_id.get(im.document_id)
            results.append(
                RetrievedImage(
                    image_id=im.id,
                    document_id=im.document_id,
                    document_title=doc.title if doc else im.original_pdf_filename,
                    crop=im.crop,
                    page_number=im.page_number,
                    caption=im.original_caption or f"Figure on page {im.page_number}",
                    ai_description=im.ai_description,
                    verified_disease_label=im.verified_disease_label,
                    is_verified=im.is_verified,
                    image_path=im.image_path,
                    related_text=im.nearby_text[:280],
                    score=0.75 if (im.document_id, im.page_number) in target_pages else 0.5,
                    thumbnail_url=f"/api/v1/assets/images/{im.id}",
                )
            )
        return results

    def hybrid_retrieve(
        self,
        db: Session,
        *,
        question: Optional[str] = None,
        image_path: Optional[Path | str] = None,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        top_k: int = 5,
        prioritize_ethiopian: bool = True,
        visual_observations: str = "",
    ) -> tuple[List[RetrievedChunk], List[RetrievedImage]]:
        """
        Combine text-space rankings and image-derived evidence rankings using
        Reciprocal Rank Fusion (RRF): sum(weight / (k + rank)).
        """
        settings = get_settings()
        k = settings.rrf_k

        ranked_lists: list[tuple[float, List[RetrievedChunk]]] = []
        retrieved_images: List[RetrievedImage] = []

        if question and question.strip():
            text_hits = self.search_text(
                db,
                question.strip(),
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=max(top_k * 2, 6),
                prioritize_ethiopian=prioritize_ethiopian,
            )
            ranked_lists.append((settings.rrf_text_weight, text_hits))

        if image_path is not None:
            retrieved_images = self.search_images(
                db,
                image_path,
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=top_k,
            )
            # Bridge image hits into text space via their captions/nearby text or VLM observations
            image_bridge_query_parts = []
            if visual_observations:
                image_bridge_query_parts.append(visual_observations)
            for img in retrieved_images[:3]:
                if img.caption and img.caption != "No caption available":
                    image_bridge_query_parts.append(img.caption)
                elif img.related_text:
                    image_bridge_query_parts.append(img.related_text[:200])
            if image_bridge_query_parts:
                bridge_hits = self.search_text(
                    db,
                    " ".join(image_bridge_query_parts)[:800],
                    crop=crop,
                    disease=disease,
                    document_id=document_id,
                    top_k=max(top_k * 2, 6),
                    prioritize_ethiopian=prioritize_ethiopian,
                )
                ranked_lists.append((settings.rrf_image_weight, bridge_hits))

        # Fuse chunk rankings using RRF (rank-based, space-agnostic)
        fused_scores: Dict[str, float] = {}
        chunk_map: Dict[str, RetrievedChunk] = {}
        for weight, hits in ranked_lists:
            for rank, chunk in enumerate(hits, start=1):
                bonus = settings.ethiopian_source_boost * 0.01 if (prioritize_ethiopian and chunk.is_ethiopian_source) else 0.0
                fused_scores[chunk.chunk_id] = fused_scores.get(chunk.chunk_id, 0.0) + (weight / (k + rank)) + bonus
                existing = chunk_map.get(chunk.chunk_id)
                if existing is None or chunk.score > existing.score:
                    chunk_map[chunk.chunk_id] = chunk

        fused_chunks = sorted(
            chunk_map.values(),
            key=lambda c: fused_scores[c.chunk_id],
            reverse=True,
        )[:top_k]
        for c in fused_chunks:
            c.rrf_score = round(fused_scores[c.chunk_id], 5)

        if not retrieved_images and fused_chunks:
            retrieved_images = self.find_related_images_for_chunks(db, fused_chunks, top_k=min(3, top_k))

        return fused_chunks, retrieved_images
