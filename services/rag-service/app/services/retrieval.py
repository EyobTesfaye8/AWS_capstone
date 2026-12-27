from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.core.config import get_settings, normalize_crop
from app.models.document import DocumentRecord, ExtractedImageRecord, TextChunkRecord
from app.schemas.rag_response import RetrievedChunk, RetrievedImage
from app.services.image_embedding import ImageEmbeddingService
from app.services.lexical_search import BM25LexicalIndex
from app.services.query_understanding import QueryAnalysis, analyze_query
from app.services.reranker import RerankerService
from app.services.text_embedding import TextEmbeddingService
from app.services.vector_store import VectorSearchHit, VectorStoreService

FIG_MENTION_RE = re.compile(r"\b(?:Fig(?:ure)?\.?\s*(\d+(?:\.\d+)*)|Plate\s*(\d+(?:\.\d+)*))", re.IGNORECASE)


def _norm_content_key(text: str) -> str:
    return re.sub(r"\W+", " ", (text or "").lower()).strip()[:240]


class MultimodalRetrievalService:
    """
    Hybrid multimodal retrieval pipeline combining:
      1. Dense vector search (BAAI/bge-m3 or hardened Unicode fallback)
      2. BM25 lexical search (exact scientific names, abbreviations, Ethiopic script)
      3. Separate visual search (SigLIP/CLIP or centered histogram fallback) + text-to-image when available
      4. Reciprocal Rank Fusion (RRF, k=60) WITHOUT double additive boosting
      5. Content deduplication & Cross-Encoder (or heuristic overlap) reranking
      6. Strict figure-to-chunk association (NO unrelated page-1 cover fallback!)
    """

    def __init__(
        self,
        vector_store: VectorStoreService,
        text_embedder: TextEmbeddingService,
        image_embedder: ImageEmbeddingService,
        lexical_index: BM25LexicalIndex | None = None,
        reranker: RerankerService | None = None,
    ) -> None:
        self.vector_store = vector_store
        self.text_embedder = text_embedder
        self.image_embedder = image_embedder
        self.lexical_index = lexical_index or BM25LexicalIndex()
        self.reranker = reranker or RerankerService()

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

    def _record_to_chunk(self, rec: TextChunkRecord, score: float, docs_by_id: Dict[str, DocumentRecord]) -> RetrievedChunk:
        doc = docs_by_id.get(rec.document_id)
        return RetrievedChunk(
            chunk_id=rec.id,
            document_id=rec.document_id,
            document_title=doc.title if doc else rec.source_filename,
            crop=rec.crop,
            document_type=rec.document_type,
            disease=rec.disease or (doc.disease if doc else None),
            page_number=rec.page_number,
            section=rec.section_title or "",
            modality=rec.modality,
            score=score,
            is_ocr=bool(rec.is_ocr),
            is_ethiopian_source=bool(rec.is_ethiopian_source),
            source_filename=rec.source_filename,
            source_url=rec.source_url or (doc.source_url if doc else None),
            content=rec.text,
        )

    def _hit_to_image(
        self,
        hit: VectorSearchHit,
        images_by_id: Dict[str, ExtractedImageRecord],
        docs_by_id: Dict[str, DocumentRecord],
        *,
        retrieval_method: Optional[str] = None,
    ) -> RetrievedImage:
        meta = hit.metadata
        doc_id = str(meta.get("document_id", ""))
        doc = docs_by_id.get(doc_id)
        rec = images_by_id.get(hit.id)
        disease_val = (rec.verified_disease_label if rec and rec.verified_disease_label else None) or (
            str(meta["disease"]) if meta.get("disease") else None
        )
        return RetrievedImage(
            image_id=hit.id,
            document_id=doc_id,
            document_title=doc.title if doc else str(meta.get("source_document") or meta.get("original_pdf_filename", "Unknown Document")),
            crop=str(meta.get("crop", doc.crop if doc else "unknown")),
            page_number=int(meta.get("page_number", rec.page_number if rec else 1)),
            caption=(rec.original_caption if rec else str(meta.get("caption") or meta.get("original_caption", ""))) or "No caption available",
            ai_description=rec.ai_description if rec else "",
            verified_disease_label=rec.verified_disease_label if rec else None,
            is_verified=bool(rec.is_verified) if rec else False,
            image_path=rec.image_path if rec else str(meta.get("image_path", "")),
            related_text=(rec.nearby_text[:280] if rec else str(meta.get("nearby_text") or hit.document)[:280]),
            score=hit.score,
            thumbnail_url=f"/api/v1/assets/images/{hit.id}",
            figure_number=(rec.figure_number if rec else None) or (str(meta["figure_number"]) if meta.get("figure_number") else None),
            disease=disease_val,
            retrieval_method=retrieval_method,
            embedding_model=str(meta.get("image_embedding_model") or meta.get("embedding_model") or self.image_embedder.model_identifier),
        )

    def _load_lookups(
        self, db: Session, doc_ids: set[str], img_ids: set[str]
    ) -> tuple[Dict[str, DocumentRecord], Dict[str, ExtractedImageRecord]]:
        docs_by_id: Dict[str, DocumentRecord] = {}
        images_by_id: Dict[str, ExtractedImageRecord] = {}
        if doc_ids:
            for d in db.query(DocumentRecord).filter(DocumentRecord.id.in_(list(doc_ids))).all():
                docs_by_id[d.id] = d
        if img_ids:
            for im in db.query(ExtractedImageRecord).filter(ExtractedImageRecord.id.in_(list(img_ids))).all():
                images_by_id[im.id] = im
        return docs_by_id, images_by_id

    @staticmethod
    def _deduplicate_chunks(chunks: List[RetrievedChunk]) -> List[RetrievedChunk]:
        seen: set[str] = set()
        out: List[RetrievedChunk] = []
        for c in chunks:
            key = _norm_content_key(c.content)
            if key and key in seen:
                continue
            if key:
                seen.add(key)
            out.append(c)
        return out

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
        exclude_references: Optional[bool] = None,
    ) -> List[RetrievedChunk]:
        settings = get_settings()
        excl_refs = settings.exclude_references_from_search if exclude_references is None else exclude_references
        norm_crop = normalize_crop(crop) if crop and crop.lower() != "all" else None
        q_emb = self.text_embedder.embed_query(query)
        raw_hits = self.vector_store.search_text(
            q_emb,
            top_k=max(top_k * 4, 20),
            crop=norm_crop,
            disease=disease,
            document_id=document_id,
            modality=modality,
            exclude_references=excl_refs,
            expected_model=self.text_embedder.model_identifier,
        )
        doc_ids = {str(h.metadata.get("document_id", "")) for h in raw_hits}
        docs_by_id, _ = self._load_lookups(db, doc_ids, set())

        # Hydrate full chunk text from SQLite/PostgreSQL so lean vector stores (e.g. Pinecone)
        # never truncate long scientific passages passed to CrossEncoder, guardrails, or citations.
        hit_ids = [h.id for h in raw_hits]
        chunk_text_map: Dict[str, str] = {}
        if hit_ids:
            for cid, ctext in (
                db.query(TextChunkRecord.id, TextChunkRecord.text)
                .filter(TextChunkRecord.id.in_(hit_ids))
                .all()
            ):
                if ctext:
                    chunk_text_map[cid] = ctext

        chunks: List[RetrievedChunk] = []
        for h in raw_hits:
            chunk = self._hit_to_chunk(h, docs_by_id)
            full_text = chunk_text_map.get(h.id)
            if full_text and len(full_text) >= len(chunk.content):
                chunk.content = full_text
            chunks.append(chunk)
        chunks = self._deduplicate_chunks(chunks)
        if prioritize_ethiopian:
            # Gentle tie-breaker only (never overrides strongly superior cosine relevance!)
            def _rank_key(c: RetrievedChunk) -> float:
                doc = docs_by_id.get(c.document_id)
                rel = doc.source_reliability if doc else 0.8
                eth_bonus = min(0.05, settings.ethiopian_source_boost) if c.is_ethiopian_source else 0.0
                return c.score * (0.95 + 0.05 * rel) + eth_bonus

            chunks.sort(key=_rank_key, reverse=True)
        return chunks[:top_k]

    def search_lexical(
        self,
        db: Session,
        query: str,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        modality: Optional[str] = None,
        top_k: int = 20,
        exclude_references: Optional[bool] = None,
    ) -> List[RetrievedChunk]:
        settings = get_settings()
        if not settings.enable_bm25:
            return []
        excl_refs = settings.exclude_references_from_search if exclude_references is None else exclude_references
        hits = self.lexical_index.search(
            db,
            query,
            top_k=top_k,
            crop=crop,
            disease=disease,
            document_id=document_id,
            modality=modality,
            exclude_references=excl_refs,
        )
        if not hits:
            return []
        chunk_ids = [h.chunk_id for h in hits]
        doc_ids = {h.document_id for h in hits}
        records = {
            r.id: r
            for r in db.query(TextChunkRecord).filter(TextChunkRecord.id.in_(chunk_ids)).all()
        }
        docs_by_id, _ = self._load_lookups(db, doc_ids, set())
        out: List[RetrievedChunk] = []
        for h in hits:
            rec = records.get(h.chunk_id)
            if rec:
                out.append(self._record_to_chunk(rec, h.score, docs_by_id))
        return self._deduplicate_chunks(out)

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
            expected_model=self.image_embedder.model_identifier,
        )
        doc_ids = {str(h.metadata.get("document_id", "")) for h in hits}
        img_ids = {h.id for h in hits}
        docs_by_id, images_by_id = self._load_lookups(db, doc_ids, img_ids)
        method = f"{self.image_embedder.active_backend}_image_to_image"
        return [self._hit_to_image(h, images_by_id, docs_by_id, retrieval_method=method) for h in hits]

    def search_images_by_text(
        self,
        db: Session,
        query: str,
        *,
        crop: Optional[str] = None,
        disease: Optional[str] = None,
        document_id: Optional[str] = None,
        top_k: int = 3,
    ) -> List[RetrievedImage]:
        """Real SigLIP/CLIP text-to-image search (returns [] when only fallback embedder is active)."""
        t_emb = self.image_embedder.embed_text_query(query)
        if t_emb is None:
            return []
        norm_crop = normalize_crop(crop) if crop and crop.lower() != "all" else None
        hits = self.vector_store.search_images(
            t_emb,
            top_k=top_k,
            crop=norm_crop,
            disease=disease,
            document_id=document_id,
            expected_model=self.image_embedder.model_identifier,
        )
        doc_ids = {str(h.metadata.get("document_id", "")) for h in hits}
        img_ids = {h.id for h in hits}
        docs_by_id, images_by_id = self._load_lookups(db, doc_ids, img_ids)
        method = f"{self.image_embedder.active_backend}_text_to_image"
        return [self._hit_to_image(h, images_by_id, docs_by_id, retrieval_method=method) for h in hits]

    def find_related_images_for_chunks(
        self,
        db: Session,
        chunks: List[RetrievedChunk],
        *,
        top_k: int = 3,
        detected_diseases: Optional[List[str]] = None,
        deduplicate_captions: bool = True,
    ) -> List[RetrievedImage]:
        """
        Strictly pair retrieved chunks ONLY with images that genuinely belong to them:
          1. Explicit linked_asset_id on the chunk (from caption or inline 'Figure N' mention)
          2. Inline 'Figure N' / 'Plate N' mentions in chunk text matched within the same document
          3. Images on the EXACT same (document_id, page_number) with a caption
        When the query names specific diseases, prioritize matching-disease figures and suppress
        unrelated-disease figures sitting on the same page.
        NEVER falls back to unrelated cover / page-1 images from other pages!
        """
        if not chunks:
            return []
        from app.services.query_understanding import detect_diseases_in_text

        doc_ids = list({c.document_id for c in chunks})
        chunk_ids = [c.chunk_id for c in chunks]
        chunk_rows = {
            r.id: r
            for r in db.query(TextChunkRecord).filter(TextChunkRecord.id.in_(chunk_ids)).all()
        }
        target_pages = {(c.document_id, c.page_number) for c in chunks}
        wanted_diseases = {d.lower() for d in (detected_diseases or [])}

        explicit_asset_ids: set[str] = set()
        mentioned_figs: set[Tuple[str, str]] = set()
        for c in chunks:
            row = chunk_rows.get(c.chunk_id)
            if row and row.linked_asset_id:
                explicit_asset_ids.add(row.linked_asset_id)
            for m in FIG_MENTION_RE.findall(c.content):
                num = m[0] or m[1]
                if num:
                    mentioned_figs.add((c.document_id, num))

        candidates = (
            db.query(ExtractedImageRecord)
            .filter(ExtractedImageRecord.document_id.in_(doc_ids))
            .all()
        )
        matched: List[Tuple[int, float, ExtractedImageRecord]] = []
        for im in candidates:
            im_num_match = re.search(r"(\d+(?:\.\d+)*)", im.figure_number or "")
            im_num = im_num_match.group(1) if im_num_match else ""
            im_diseases = {
                d.lower()
                for d in detect_diseases_in_text(f"{im.original_caption or ''} {im.verified_disease_label or ''}")
            }
            if wanted_diseases and im_diseases and not (wanted_diseases & im_diseases):
                # Do not pair e.g. a gray-leaf-spot figure with a turcicum-leaf-blight query!
                continue
            dis_match_boost = 0 if (wanted_diseases and (wanted_diseases & im_diseases)) else 1

            if im.id in explicit_asset_ids:
                matched.append((dis_match_boost * 3 + 0, 0.90 if dis_match_boost == 0 else 0.85, im))
            elif im_num and (im.document_id, im_num) in mentioned_figs:
                matched.append((dis_match_boost * 3 + 1, 0.85, im))
            elif (im.document_id, im.page_number) in target_pages and (im.original_caption or im.is_verified):
                matched.append((dis_match_boost * 3 + 2, 0.70, im))

        if not matched:
            return []

        matched.sort(key=lambda item: (item[0], item[2].page_number, item[2].id))
        docs_by_id = {
            d.id: d for d in db.query(DocumentRecord).filter(DocumentRecord.id.in_(doc_ids)).all()
        }

        results: List[RetrievedImage] = []
        seen_cap_pages: set[Tuple[str, int, str]] = set()
        for _priority, assoc_score, im in matched:
            cap_key = (im.document_id, im.page_number, (im.original_caption or "").strip().lower())
            if deduplicate_captions and cap_key[2] and cap_key in seen_cap_pages:
                continue
            seen_cap_pages.add(cap_key)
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
                    score=assoc_score,
                    thumbnail_url=f"/api/v1/assets/images/{im.id}",
                    figure_number=im.figure_number,
                    disease=im.verified_disease_label,
                    retrieval_method="chunk_figure_link",
                    embedding_model=im.embedding_model,
                )
            )
            if len(results) >= top_k:
                break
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
        include_images: bool = True,
        query_analysis: Optional[QueryAnalysis] = None,
        exclude_references: Optional[bool] = None,
    ) -> tuple[List[RetrievedChunk], List[RetrievedImage], Dict[str, int]]:
        """
        Combine Dense Vector Retrieval + BM25 Lexical Retrieval + optional Image Bridge
        using Reciprocal Rank Fusion (RRF: sum(weight / (k + rank))), then deduplicate and rerank.
        """
        settings = get_settings()
        k = settings.rrf_k
        excl_refs = settings.exclude_references_from_search if exclude_references is None else exclude_references

        clean_q = (question or "").strip()
        qa = query_analysis or (analyze_query(clean_q, crop) if clean_q else None)
        search_q = qa.expanded_query if (qa and qa.expanded_query) else clean_q
        candidate_k = max(top_k * 4, 20)

        ranked_lists: list[tuple[float, List[RetrievedChunk]]] = []
        retrieved_images: List[RetrievedImage] = []
        counts = {"dense_hits": 0, "lexical_hits": 0, "image_hits": 0}

        # Dynamically favor BM25 over hash-fallback dense vectors when real BGE-M3 is unavailable (Bug B6)
        dense_w = 0.30 if self.text_embedder.is_fallback else settings.rrf_text_weight
        lex_w = 0.70 if self.text_embedder.is_fallback else settings.rrf_lexical_weight

        if clean_q:
            # 1. Dense vector retrieval (NO linear Ethiopian boost here — avoid double boosting!)
            dense_hits = self.search_text(
                db,
                search_q,
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=candidate_k,
                prioritize_ethiopian=False,
                exclude_references=excl_refs,
            )
            counts["dense_hits"] = len(dense_hits)
            if dense_hits:
                ranked_lists.append((dense_w, dense_hits))

            # 2. BM25 lexical retrieval
            lexical_hits = self.search_lexical(
                db,
                search_q,
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=candidate_k,
                exclude_references=excl_refs,
            )
            counts["lexical_hits"] = len(lexical_hits)
            if lexical_hits:
                ranked_lists.append((lex_w, lexical_hits))

        if image_path is not None:
            retrieved_images = self.search_images(
                db,
                image_path,
                crop=crop,
                disease=disease,
                document_id=document_id,
                top_k=top_k,
            )
            counts["image_hits"] = len(retrieved_images)
            bridge_parts: List[str] = []
            if visual_observations:
                bridge_parts.append(visual_observations)
            for img in retrieved_images[:2]:
                if img.verified_disease_label:
                    bridge_parts.append(img.verified_disease_label)
                if img.caption and img.caption != "No caption available":
                    bridge_parts.append(img.caption)
            if bridge_parts:
                bridge_q = " ".join(bridge_parts)[:600]
                bridge_hits = self.search_text(
                    db,
                    bridge_q,
                    crop=crop,
                    disease=disease,
                    document_id=document_id,
                    top_k=candidate_k,
                    prioritize_ethiopian=False,
                    exclude_references=excl_refs,
                )
                if bridge_hits:
                    ranked_lists.append((settings.rrf_image_weight, bridge_hits))
                bridge_lex = self.search_lexical(
                    db,
                    bridge_q,
                    crop=crop,
                    disease=disease,
                    document_id=document_id,
                    top_k=candidate_k,
                    exclude_references=excl_refs,
                )
                if bridge_lex:
                    ranked_lists.append((settings.rrf_image_weight * 0.6, bridge_lex))

        # 3. Reciprocal Rank Fusion (pure rank-based, space-agnostic, no additive boost corruption)
        fused_scores: Dict[str, float] = {}
        chunk_map: Dict[str, RetrievedChunk] = {}
        for weight, hits in ranked_lists:
            for rank, chunk in enumerate(hits, start=1):
                fused_scores[chunk.chunk_id] = fused_scores.get(chunk.chunk_id, 0.0) + (weight / (k + rank))
                existing = chunk_map.get(chunk.chunk_id)
                if existing is None or chunk.score > existing.score:
                    chunk_map[chunk.chunk_id] = chunk

        fused_candidates = sorted(
            chunk_map.values(),
            key=lambda c: fused_scores[c.chunk_id],
            reverse=True,
        )[: max(top_k * 3, 15)]
        for c in fused_candidates:
            c.rrf_score = round(fused_scores[c.chunk_id], 5)

        fused_candidates = self._deduplicate_chunks(fused_candidates)

        # 4. Rerank (cross-encoder if available, else deterministic lexical-coverage fallback)
        if clean_q and fused_candidates:
            reranked = self.reranker.rerank(clean_q, fused_candidates, analysis=qa, top_k=max(top_k * 2, top_k))
        else:
            reranked = fused_candidates

        # 5. Filter out totally irrelevant noise below min_retrieval_score
        if settings.min_retrieval_score > 0 and reranked:
            filtered = [c for c in reranked if c.score >= settings.min_retrieval_score]
            reranked = filtered if filtered else reranked[:1]

        # 6. Apply gentle post-rerank Ethiopian tie-breaker (bounded so relevance dominates!)
        if prioritize_ethiopian and reranked:
            tie_bonus = min(0.05, settings.ethiopian_source_boost) * 0.6
            reranked.sort(
                key=lambda c: c.score + (tie_bonus if c.is_ethiopian_source else 0.0),
                reverse=True,
            )

        final_chunks = reranked[:top_k]

        # 7. Attach matching figures using rank-based RRF fusion of SigLIP visual rank + metadata figure-link rank
        if include_images and not retrieved_images:
            from app.services.query_understanding import detect_diseases_in_text

            img_limit = min(5, top_k)
            vis_candidates: List[RetrievedImage] = []
            # Use SigLIP text-to-image for English queries; for non-English queries ('am'/'om'/'mixed')
            # bridge through the multilingual BGE-M3 retrieved chunks & captions instead.
            if clean_q and self.image_embedder.supports_text_to_image and (qa is None or qa.language == "en"):
                raw_vis = self.search_images_by_text(
                    db,
                    clean_q,
                    crop=crop,
                    disease=disease,
                    document_id=document_id,
                    top_k=max(top_k * 2, 10),
                )
                wanted_dis = {d.lower() for d in (qa.detected_diseases if qa else [])}
                if wanted_dis:
                    filtered_vis: List[RetrievedImage] = []
                    for im in raw_vis:
                        im_dis = {
                            d.lower()
                            for d in detect_diseases_in_text(f"{im.caption or ''} {im.verified_disease_label or ''} {im.disease or ''}")
                        }
                        if im_dis and not (wanted_dis & im_dis):
                            continue
                        filtered_vis.append(im)
                    vis_candidates = filtered_vis
                else:
                    vis_candidates = raw_vis

            link_candidates: List[RetrievedImage] = []
            if final_chunks:
                link_candidates = self.find_related_images_for_chunks(
                    db,
                    final_chunks,
                    top_k=max(top_k * 2, 10),
                    detected_diseases=qa.detected_diseases if qa else None,
                    deduplicate_captions=False if vis_candidates else True,
                )

            if vis_candidates and link_candidates:
                # Pure rank-based RRF (never mixes raw SigLIP cosine with metadata association score!)
                link_w, vis_w = 0.65, 0.35
                rrf_img_scores: Dict[str, float] = {}
                img_map: Dict[str, RetrievedImage] = {}
                in_vis: set[str] = set()
                in_link: set[str] = set()

                for rank, im in enumerate(link_candidates, start=1):
                    rrf_img_scores[im.image_id] = rrf_img_scores.get(im.image_id, 0.0) + (link_w / (k + rank))
                    img_map.setdefault(im.image_id, im)
                    in_link.add(im.image_id)
                for rank, im in enumerate(vis_candidates, start=1):
                    rrf_img_scores[im.image_id] = rrf_img_scores.get(im.image_id, 0.0) + (vis_w / (k + rank))
                    img_map.setdefault(im.image_id, im)
                    in_vis.add(im.image_id)

                max_possible = (link_w + vis_w) / (k + 1)
                fused_imgs = sorted(img_map.values(), key=lambda x: rrf_img_scores[x.image_id], reverse=True)
                retrieved_images = []
                for im in fused_imgs[:img_limit]:
                    if im.image_id in in_vis and im.image_id in in_link:
                        method = "hybrid_rrf_siglip_and_figure_link"
                    elif im.image_id in in_vis:
                        method = im.retrieval_method or "siglip_text_to_image"
                    else:
                        method = im.retrieval_method or "chunk_figure_link"
                    norm_score = round(min(1.0, rrf_img_scores[im.image_id] / max_possible), 4)
                    retrieved_images.append(im.model_copy(update={"score": norm_score, "retrieval_method": method}))
            elif vis_candidates:
                retrieved_images = vis_candidates[:img_limit]
            else:
                retrieved_images = link_candidates[:img_limit]

            counts["image_hits"] = len(retrieved_images)

        return final_chunks, retrieved_images, counts
