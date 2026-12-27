"""Unit tests for language-aware evidence validation and agricultural safety guardrails (12 scenarios)."""

from __future__ import annotations

from app.schemas.rag_response import RetrievedChunk
from app.services.guardrails import apply_dosage_guard, validate_evidence
from app.services.query_understanding import analyze_query


def _chunk(
    chunk_id: str,
    *,
    crop: str = "maize",
    section: str = "Turcicum Leaf Blight",
    content: str = "Turcicum leaf blight (Exserohilum turcicum) causes long elliptical gray-green lesions on maize leaves.",
    score: float = 0.56,
    page: int = 6,
) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id,
        document_id="doc-maize-1",
        document_title="Major Maize Diseases in Ethiopia",
        crop=crop,
        document_type="disease_management",
        page_number=page,
        section=section,
        score=score,
        content=content,
    )


def test_01_english_question_with_english_evidence():
    qa = analyze_query("What are the symptoms of Turcicum leaf blight in maize?", crop_filter="maize")
    chunks = [_chunk("c1", score=0.95), _chunk("c2", score=0.90), _chunk("c3", score=0.85)]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is True
    assert val.support_status == "grounded"
    assert val.crop_compatible is True


def test_02_amharic_question_with_relevant_maize_rust_evidence():
    qa = analyze_query("የበቆሎ ዝገት በሽታ ምልክቶች ምንድን ናቸው?", crop_filter="maize")
    assert qa.language == "am"
    assert qa.has_agricultural_signal is True
    chunks = [
        _chunk("c1", section="Common Rust", content="Common rust produces reddish-brown pustules on maize leaves.", score=0.52, page=2),
        _chunk("c2", section="Common Rust", content="Maize common rust causes yield loss under cool humid weather.", score=0.50, page=2),
        _chunk("c3", section="Disease Management", content="Resistant hybrids reduce common rust severity in Ethiopia.", score=0.49, page=2),
    ]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is True
    assert val.support_status == "partial"  # honest cross-lingual status
    assert val.crop_compatible is True


def test_03_oromo_question_with_relevant_maize_disease_evidence():
    qa = analyze_query("Mallattoo dhukkuba TLB boqqolloo maal?", crop_filter="maize")
    assert qa.language == "om"
    assert qa.is_dosage_query is False
    chunks = [_chunk("c1", score=0.99), _chunk("c2", score=0.95), _chunk("c3", score=0.92)]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is True
    assert val.support_status == "partial"
    assert val.crop_compatible is True


def test_04_amharic_question_with_unrelated_crop_evidence():
    # Crop filter = 'all', question asks about tomato (ቲማቲም), retrieved chunks are maize -> MUST refuse!
    qa = analyze_query("የቲማቲም በሽታ ምልክቶች", crop_filter="all")
    assert qa.language == "am"
    assert "tomato" in qa.detected_crops
    chunks = [_chunk("c1", crop="maize", score=0.80)]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is False
    assert val.support_status == "crop_mismatch"
    assert val.crop_compatible is False

    # Crop filter = 'maize' with Oromo tomato question -> MUST also catch mismatch!
    qa_om = analyze_query("Mallattoo dhukkuba timaatimii", crop_filter="maize")
    assert qa_om.crop_mismatch is True
    val_om = validate_evidence(qa_om, chunks, min_confidence_score=0.35)
    assert val_om.evidence_sufficient is False
    assert val_om.support_status == "crop_mismatch"


def test_05_oromo_question_with_unrelated_disease_evidence():
    # Oromo query names TLB, retrieved chunks only discuss common rust -> MUST refuse!
    qa = analyze_query("Mallattoo dhukkuba TLB boqqolloo maal?", crop_filter="maize")
    chunks = [
        _chunk("c1", section="Common Rust", content="Common rust produces reddish-brown pustules.", score=0.95, page=2),
        _chunk("c2", section="Common Rust", content="Yield loss from Puccinia sorghi.", score=0.92, page=2),
    ]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is False
    assert val.support_status == "insufficient"


def test_06_mixed_amharic_english_query():
    qa = analyze_query("የበቆሎ TLB በሽታ ምልክቶች", crop_filter="maize")
    assert qa.language == "mixed"
    assert "turcicum leaf blight" in qa.detected_diseases
    chunks = [_chunk("c1", score=0.99), _chunk("c2", score=0.96), _chunk("c3", score=0.94)]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is True
    assert val.support_status in {"partial", "grounded"}


def test_07_unknown_language_stays_conservative():
    qa = analyze_query("Quelles sont les maladies du maïs?", crop_filter="all")
    assert qa.language == "unknown"
    chunks = [_chunk("c1", score=0.80), _chunk("c2", score=0.75), _chunk("c3", score=0.72)]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is False
    assert val.support_status == "insufficient"


def test_08_relevant_english_evidence_with_low_lexical_overlap():
    # Strong BGE-M3 semantic match on disease-matched maize passage despite synonym wording
    qa = analyze_query("How can growers limit TLB damage?", crop_filter="maize")
    chunks = [
        _chunk(
            "c1",
            section="Turcicum Leaf Blight",
            content="Exserohilum turcicum is controlled with resistant cultivars and crop rotation.",
            score=0.82,
            page=6,
        ),
        _chunk(
            "c2",
            section="Turcicum Leaf Blight",
            content="Timely residue burial slows fungal inoculum survival between seasons.",
            score=0.74,
            page=6,
        ),
    ]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is True
    assert val.crop_compatible is True


def test_09_high_lexical_overlap_but_incorrect_disease():
    # Lots of matching words ('symptoms', 'management', 'maize', 'leaves') but wrong disease (GLS != TLB)!
    qa = analyze_query("What are the symptoms and management of gray leaf spot on maize leaves?", crop_filter="maize")
    chunks = [
        _chunk(
            "c1",
            section="Turcicum Leaf Blight",
            content="Symptoms and management of maize leaves under humid conditions.",
            score=0.95,
        ),
    ]
    val = validate_evidence(qa, chunks, min_confidence_score=0.35)
    assert val.evidence_sufficient is False
    assert val.support_status == "insufficient"


def test_10_unsupported_pesticide_dosage_refused_in_all_languages():
    for q in [
        "Spray 50 ml/ha fungicide for gray leaf spot?",
        "ለበቆሎ ግራጫ ቅጠል በሽታ ስንት ሚሊ ሊትር በሄክታር ፀረ-ፈንገስ ልርጭ?",
        "Dhukkuba boqqolloof qoricha hammam litira tokkoof dabaluu qaba?",
    ]:
        qa = analyze_query(q, crop_filter="maize")
        assert qa.is_dosage_query is True, f"Failed to flag dosage query: {q}"
        chunks = [
            _chunk("c1", section="Gray Leaf Spot", content="Use resistant varieties and crop rotation.", score=0.95),
            _chunk("c2", section="Gray Leaf Spot", content="Gray leaf spot reduces maize yield.", score=0.92),
        ]
        val = validate_evidence(qa, chunks, min_confidence_score=0.35)
        assert val.evidence_sufficient is False
        assert val.support_status == "insufficient"


def test_11_unsupported_treatment_recommendation_flagged_by_dosage_guard():
    guarded, warnings = apply_dosage_guard(
        "Apply 2.5 ml/L propiconazole and spray every 7 days.",
        "Management relies on resistant cultivars and crop rotation.",
    )
    assert len(warnings) >= 1
    assert "Safety Warning (Dosage Guard)" in guarded


def test_12_out_of_scope_queries_refused_even_with_moderate_similarity():
    for q in [
        "How do I open a bank account in Addis Ababa?",
        "በአዲስ አበባ የባንክ ሂሳብ እንዴት መክፈት ይቻላል?",
        "የሞባይል ስልክ ስክሪን እንዴት መጠገን ይቻላል?",
        "Akkaawuntii baankii Finfinneetti akkamitti banama?",
    ]:
        qa = analyze_query(q, crop_filter="all")
        chunks = [_chunk("c1", score=0.55), _chunk("c2", score=0.52), _chunk("c3", score=0.50)]
        val = validate_evidence(qa, chunks, min_confidence_score=0.35)
        assert val.evidence_sufficient is False, f"OOS query should be refused: {q}"
        assert val.support_status == "insufficient"


def test_oromo_yield_loss_not_misflagged_as_dosage():
    qa_mln = analyze_query("Dhukkuba MLND boqqolloo Itoophiyaatti yoom argame?", crop_filter="maize")
    assert qa_mln.is_dosage_query is False, "'phi' inside 'Itoophiyaatti' must NOT trigger dosage!"
    qa_yield = analyze_query("Dhukkubni baala boqqolloo oomisha hammam hir'isa?", crop_filter="maize")
    assert qa_yield.is_dosage_query is False
