"""Unit tests for deterministic language detection and language-aware reranking."""

from __future__ import annotations

import pytest

from app.schemas.rag_response import RetrievedChunk
from app.services.query_understanding import analyze_query, detect_language
from app.services.reranker import RerankerService, is_english_only_reranker_model


def _make_chunks() -> list[RetrievedChunk]:
    return [
        RetrievedChunk(
            chunk_id="c1",
            document_id="doc1",
            document_title="Maize Guide",
            crop="maize",
            document_type="disease_management",
            page_number=6,
            section="Turcicum Leaf Blight",
            score=0.5591,
            rrf_score=0.016,
            content="Turcicum leaf blight causes long elliptical lesions on maize leaves.",
        ),
        RetrievedChunk(
            chunk_id="c2",
            document_id="doc1",
            document_title="Maize Guide",
            crop="maize",
            document_type="disease_management",
            page_number=2,
            section="Common Rust",
            score=0.4866,
            rrf_score=0.012,
            content="Common rust produces reddish-brown pustules on maize leaves.",
        ),
    ]


@pytest.mark.parametrize(
    "text,expected",
    [
        ("What are the symptoms of Turcicum leaf blight in maize?", "en"),
        ("How to manage Exserohilum turcicum?", "en"),
        ("Capital of France", "en"),
        ("የበቆሎ ዝገት በሽታ ምልክቶች ምንድን ናቸው?", "am"),
        ("በበቆሎ ቅጠል ላይ የቱርሲከም ቅጠል በሽታ ምልክቶች", "am"),
        ("Mallattoo dhukkuba baala boqqolloo maal?", "om"),
        ("Qoricha dhukkuba boqqolloo akkamitti argama?", "om"),
        ("Mallattoo dhukkuba TLB boqqolloo maal?", "om"),
        ("የበቆሎ TLB በሽታ ምልክቶች", "mixed"),
        ("What are the symptoms of dhukkuba boqqolloo?", "mixed"),
        ("", "unknown"),
        ("12345 ???", "unknown"),
        ("مرحبا كيف حالك", "unknown"),
        ("Quelles sont les maladies du maïs?", "unknown"),
    ],
)
def test_detect_language(text: str, expected: str):
    assert detect_language(text) == expected


def test_model_multilingual_classification():
    assert is_english_only_reranker_model("cross-encoder/ms-marco-MiniLM-L-6-v2") is True
    assert is_english_only_reranker_model("BAAI/bge-reranker-base") is True
    assert is_english_only_reranker_model("unknown/custom-reranker") is True
    assert is_english_only_reranker_model("BAAI/bge-reranker-v2-m3") is False
    assert is_english_only_reranker_model("Alibaba-NLP/gte-multilingual-reranker-base") is False
    assert is_english_only_reranker_model("cross-encoder/mmarco-mMiniLMv2-L12-H384-v1") is False


def test_english_only_reranker_bypasses_non_english_and_preserves_scores():
    svc = RerankerService(backend="heuristic", model_name="cross-encoder/ms-marco-MiniLM-L-6-v2")
    # Simulate an active loaded English-only CrossEncoder that would crush non-English pairs to 0.001
    class _CrushingModel:
        def predict(self, pairs):
            return [-7.0 for _ in pairs]

    svc._model = _CrushingModel()
    svc._active_backend = "cross-encoder"
    svc._is_fallback = False
    svc._is_english_only = True

    chunks = _make_chunks()

    # English MUST invoke the CrossEncoder
    en_q = "What are the symptoms of Turcicum leaf blight?"
    en_res = svc.rerank(en_q, chunks, analysis=analyze_query(en_q), top_k=2)
    assert svc.last_decision["language"] == "en"
    assert svc.last_decision["action"] == "reranked_cross_encoder"
    assert en_res[0].score < 0.01  # confirms the stub model actually ran for EN

    # Amharic, Oromo, mixed, and unknown MUST bypass and preserve exact BGE-M3 scores & ranking
    for q, expected_lang in [
        ("በበቆሎ ቅጠል ላይ የቱርሲከም ቅጠል በሽታ ምልክቶች", "am"),
        ("Mallattoo dhukkuba TLB boqqolloo maal?", "om"),
        ("የበቆሎ TLB በሽታ ምልክቶች", "mixed"),
        ("12345 ???", "unknown"),
    ]:
        res = svc.rerank(q, chunks, analysis=analyze_query(q), top_k=2)
        assert svc.last_decision["language"] == expected_lang
        assert svc.last_decision["action"] == "bypassed_english_only_reranker"
        assert [c.chunk_id for c in res] == ["c1", "c2"]
        assert [c.score for c in res] == [0.5591, 0.4866]


def test_multilingual_reranker_is_allowed_for_non_english():
    svc = RerankerService(backend="heuristic", model_name="BAAI/bge-reranker-v2-m3")

    class _MultilingualModel:
        def predict(self, pairs):
            return [2.0, 0.1]

    svc._model = _MultilingualModel()
    svc._active_backend = "cross-encoder"
    svc._is_fallback = False
    svc._is_english_only = is_english_only_reranker_model(svc.model_name)

    am_q = "በበቆሎ ቅጠል ላይ የቱርሲከም ቅጠል በሽታ ምልክቶች"
    res = svc.rerank(am_q, _make_chunks(), analysis=analyze_query(am_q), top_k=2)
    assert svc.last_decision["language"] == "am"
    assert svc.last_decision["action"] == "reranked_cross_encoder"
    assert res[0].score > 0.85


def test_heuristic_fallback_also_bypasses_non_english():
    svc = RerankerService(backend="heuristic", model_name="cross-encoder/ms-marco-MiniLM-L-6-v2")
    am_q = "የበቆሎ ዝገት በሽታ ምልክቶች ምንድን ናቸው?"
    res = svc.rerank(am_q, _make_chunks(), analysis=analyze_query(am_q), top_k=2)
    assert svc.last_decision["action"] == "bypassed_heuristic_non_english"
    assert [c.score for c in res] == [0.5591, 0.4866]
