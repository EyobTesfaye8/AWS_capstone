"""Callable RAG tool adapter wrapping Member 2's live FarmPrint RAG API."""

import os
from typing import Optional

from app.schemas.rag_input import Passage

KNOWN_CROP_PREFIXES = {
    "apple", "bean", "coffee", "corn", "maize", "pepper", "potato", "tomato", "wheat"
}


def normalize_crop(crop: Optional[str]) -> Optional[str]:
    if not crop:
        return None
    cleaned = crop.strip().lower()
    if not cleaned or cleaned == "all":
        return None
    return "maize" if cleaned == "corn" else cleaned


def normalize_condition(label: Optional[str]) -> Optional[str]:
    if not label:
        return None
    cleaned = label.strip()
    if not cleaned:
        return None
    if "_" in cleaned:
        parts = [p for p in cleaned.split("_") if p]
        if len(parts) >= 2 and parts[0].lower() in KNOWN_CROP_PREFIXES:
            return " ".join(parts[1:]).lower()
        return " ".join(parts).lower()
    return cleaned


def _rag_base_url() -> str:
    return os.getenv("RAG_SERVICE_URL", "https://13-51-237-3.sslip.io").rstrip("/")


def _rag_timeout() -> float:
    return float(os.getenv("RAG_SERVICE_TIMEOUT_SEC", "25"))


def search_rag_passages(
    query: str,
    crop: Optional[str] = None,
    condition: Optional[str] = None,
    top_k: int = 5,
) -> list[Passage]:
    """Tool 1: Retrieve grounded passages from FarmPrint RAG GET /protocols."""
    base = _rag_base_url()
    if not base:
        return []

    params: dict[str, str | int] = {"q": query[:300], "top_k": max(1, min(top_k, 10))}
    norm_crop = normalize_crop(crop)
    norm_cond = normalize_condition(condition)
    if norm_crop:
        params["crop"] = norm_crop
    if norm_cond:
        params["condition"] = norm_cond

    try:
        import httpx
        with httpx.Client(timeout=_rag_timeout()) as client:
            resp = client.get(f"{base}/protocols", params=params)
            resp.raise_for_status()
            data = resp.json()
    except Exception:
        return []

    raw_items = data.get("results") or data.get("passages") or []
    passages: list[Passage] = []
    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        text = str(item.get("passage") or item.get("text") or "").strip()
        if not text:
            continue
        raw_score = item.get("score") if "score" in item else item.get("relevance_score", 0.0)
        try:
            score = max(0.0, min(1.0, float(raw_score)))
        except (TypeError, ValueError):
            score = 0.0
        doc_id = str(item.get("document_id") or item.get("chunk_id") or f"doc_{idx+1}")
        page = item.get("page_number")
        chunk_id = str(item.get("chunk_id") or (f"{doc_id}_p{page}_{idx+1}" if page is not None else f"{doc_id}_{idx+1}"))
        title = str(item.get("source_title") or doc_id).strip()
        url = str(item.get("source_url") or "").strip()
        passages.append(
            Passage(
                chunk_id=chunk_id,
                text=text,
                source_title=title,
                source_url=url,
                relevance_score=score,
            )
        )
    return passages


def _disambiguate_non_maize_rust(text: str, crop: Optional[str]) -> str:
    """Work around FarmPrint RAG mapping bare 'rust' to maize 'common rust'."""
    import re

    norm = (crop or "").strip().lower()
    if not norm or norm in ("maize", "corn"):
        return text
    if norm == "coffee":
        return re.sub(r"\b(?:coffee\s+)?leaf\s+rust\b|\brust\b", "Hemileia vastatrix (CLR)", text, flags=re.I)
    if norm == "wheat":
        return re.sub(r"\b(?:wheat\s+)?(?:stripe|yellow)\s+rust\b", "Puccinia striiformis (YR)", text, flags=re.I)
    if norm == "bean":
        return re.sub(r"\b(?:common\s+)?bean\s+rust\b|\brust\b", "Uromyces appendiculatus", text, flags=re.I)
    if norm == "apple":
        return re.sub(r"\bcedar[\s-]+apple\s+rust\b", "Gymnosporangium juniperi-virginianae", text, flags=re.I)
    return text


def query_rag_answer(
    question: str,
    crop: Optional[str] = None,
    disease: Optional[str] = None,
    top_k: int = 5,
    prioritize_ethiopian: bool = True,
) -> dict:
    """Tool 2: Query FarmPrint RAG LLM (/api/v1/rag/query) for grounded reasoning."""
    base = _rag_base_url()
    norm_crop = normalize_crop(crop)
    norm_disease = normalize_condition(disease)
    safe_q = _disambiguate_non_maize_rust(question.strip(), norm_crop)
    payload: dict = {
        "question": safe_q[:1480],
        "top_k": max(1, min(top_k, 10)),
        "include_images": False,
        "prioritize_ethiopian": prioritize_ethiopian,
    }
    if norm_crop:
        payload["crop"] = norm_crop
    if norm_disease:
        payload["disease"] = _disambiguate_non_maize_rust(norm_disease, norm_crop)

    import httpx
    with httpx.Client(timeout=max(_rag_timeout(), 40.0)) as client:
        resp = client.post(f"{base}/api/v1/rag/query", json=payload)
        resp.raise_for_status()
        return resp.json()


def dedupe_citations(raw_sources: list[dict | str], retrieved_chunks: Optional[list[dict]] = None) -> list[dict]:
    """Strip chunk/page suffixes when deduplicating repeated references."""
    import re
    seen: set[str] = set()
    cleaned: list[dict] = []
    chunks = retrieved_chunks or []

    for idx, entry in enumerate(raw_sources):
        if isinstance(entry, dict):
            title = str(entry.get("source_title") or "").strip()
            url = str(entry.get("source_url") or "").strip()
        else:
            s = str(entry).strip()
            if " - http" in s:
                title, url = s.rsplit(" - ", 1)
                title, url = title.strip(), url.strip()
            else:
                title = re.sub(r"\s*-\s*$", "", s).strip()
                url = str((chunks[idx] if idx < len(chunks) else {}).get("source_url") or "").strip()

        short_title = re.sub(r"\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$", "", title).strip() or title
        key = short_title.lower()
        if not key or key in seen:
            continue
        seen.add(key)
        cleaned.append({"source_title": short_title, "source_url": url})
    return cleaned
