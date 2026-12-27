from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List, Set, Tuple

from app.schemas.rag_response import RetrievedChunk, RetrievedImage
from app.services.query_understanding import QueryAnalysis, normalize_text_for_match, tokenize_for_search

# Patterns that represent prescriptive chemical dosages, spray rates, mixing ratios, or PHIs
DOSAGE_PATTERN = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:-\s*\d+(?:\.\d+)?)?\s*"
    r"(?:ml|l|litre|liter|g|gm|gram|kg|oz|tbsp|tsp|tablespoon|teaspoon|cc|drops?)\s*"
    r"(?:/|per)\s*(?:ha|hectare|acre|l|litre|liter|water|tank|knapsack|pump|m2|sqm)\b"
    r"|\bspray\s+every\s+\d+\s*(?:-\s*\d+\s*)?days?\b"
    r"|\bpre[- ]harvest\s+interval\s*(?:of|:)?\s*\d+\s*days?\b",
    re.IGNORECASE,
)

CITATION_INDEX_PATTERN = re.compile(r"\[(\d+)\]")


@dataclass
class EvidenceValidation:
    evidence_sufficient: bool
    support_status: str  # grounded | partial | insufficient | crop_mismatch
    retrieval_strength: str  # strong | moderate | weak | none
    evidence_coverage: float
    crop_compatible: bool
    reasons: List[str] = field(default_factory=list)


def validate_evidence(
    analysis: QueryAnalysis,
    chunks: List[RetrievedChunk],
    *,
    min_confidence_score: float = 0.35,
) -> EvidenceValidation:
    """
    Multi-signal evidence validator replacing raw single-chunk cosine thresholding.
    Separates retrieval strength, facet coverage, crop/disease compatibility, and sufficiency.
    """
    reasons: List[str] = []

    if analysis.crop_mismatch:
        reasons.append(analysis.mismatch_warning or "Selected crop filter conflicts with the query.")
        return EvidenceValidation(
            evidence_sufficient=False,
            support_status="crop_mismatch",
            retrieval_strength="weak" if chunks else "none",
            evidence_coverage=0.0,
            crop_compatible=False,
            reasons=reasons,
        )

    if not chunks:
        reasons.append("No matching evidence chunks passed retrieval filters.")
        return EvidenceValidation(
            evidence_sufficient=False,
            support_status="insufficient",
            retrieval_strength="none",
            evidence_coverage=0.0,
            crop_compatible=True,
            reasons=reasons,
        )

    best_score = max(c.score for c in chunks)
    avg_top3 = sum(c.score for c in chunks[:3]) / min(3, len(chunks))

    # Compute fraction of query content terms actually covered across retrieved chunks
    q_terms: Set[str] = set(analysis.content_terms)
    coverage = 0.0
    if q_terms:
        corpus_tokens: Set[str] = set()
        for c in chunks[:5]:
            corpus_tokens.update(tokenize_for_search(f"{c.section} {c.content}", remove_stopwords=True, stem=True))
        coverage = round(len(q_terms & corpus_tokens) / len(q_terms), 2)
    else:
        coverage = 1.0 if best_score >= min_confidence_score else 0.0

    # Check if detected diseases appear explicitly in retrieved evidence (independent of language!)
    disease_matched = True
    if analysis.detected_diseases:
        combined_norm = normalize_text_for_match(" ".join(f"{c.section} {c.content}" for c in chunks[:5]))
        disease_matched = any(
            d in combined_norm or any(s.lower() in combined_norm for s in analysis.scientific_names)
            for d in analysis.detected_diseases
        )
        if not disease_matched:
            reasons.append(
                f"Retrieved chunks do not explicitly mention requested disease(s): {', '.join(analysis.detected_diseases)}."
            )

    # Check retrieved document crop metadata matches detected crop even when crop_filter='all'
    crop_meta_matched = True
    if analysis.detected_crops:
        chunk_crops = {(c.crop or "").strip().lower() for c in chunks[:5] if (c.crop or "").strip()}
        if chunk_crops and not (chunk_crops & {cr.lower() for cr in analysis.detected_crops}):
            crop_meta_matched = False
            reasons.append(
                f"Retrieved evidence crop metadata ({', '.join(sorted(chunk_crops))}) does not match "
                f"requested crop(s): {', '.join(analysis.detected_crops)}."
            )
            return EvidenceValidation(
                evidence_sufficient=False,
                support_status="crop_mismatch",
                retrieval_strength="weak",
                evidence_coverage=coverage,
                crop_compatible=False,
                reasons=reasons,
            )

    # Safety gate (language-independent!): never claim sufficient support for prescriptive chemical
    # dosage questions when retrieved documents contain no explicit verified dosage/interval data.
    if analysis.is_dosage_query:
        combined_text = "\n".join(c.content for c in chunks[:5])
        if not DOSAGE_PATTERN.search(combined_text):
            reasons.append(
                "The question asks for a specific pesticide dosage, spray rate, or interval, "
                "but the retrieved evidence does not contain verified chemical dosage instructions. "
                "Consult an approved product label and local Ethiopian agricultural extension agent (DA)."
            )
            return EvidenceValidation(
                evidence_sufficient=False,
                support_status="insufficient",
                retrieval_strength="weak",
                evidence_coverage=coverage,
                crop_compatible=True,
                reasons=reasons,
            )

    lang = (analysis.language or "unknown").lower()

    # Multilingual cross-lingual validation ('am', 'om', 'mixed'):
    # English token overlap cannot measure cross-lingual similarity against an English corpus,
    # so combine semantic strength + crop/disease metadata + agricultural domain anchor.
    # NEVER accept on raw cosine score alone.
    if lang in {"am", "om", "mixed"}:
        # Calibrated from live 1024-d BAAI/bge-m3 distributions:
        # OOS AM/OM noise ceiling ~0.34-0.436; relevant AM/OM hits 0.48-1.00.
        min_xl_score = max(min_confidence_score, 0.46)
        min_xl_avg3 = max(min_confidence_score, 0.44)
        has_ag_signal = bool(getattr(analysis, "has_agricultural_signal", True))

        if not has_ag_signal:
            reasons.append(
                "No recognized agricultural crop, disease, or domain signal detected in non-English query."
            )
            return EvidenceValidation(
                evidence_sufficient=False,
                support_status="insufficient",
                retrieval_strength="weak",
                evidence_coverage=coverage,
                crop_compatible=True,
                reasons=reasons,
            )

        if best_score >= max(min_xl_score + 0.14, 0.60) and avg_top3 >= min_xl_avg3 and disease_matched and crop_meta_matched:
            strength = "strong"
        elif best_score >= min_xl_score and avg_top3 >= min_xl_avg3 and disease_matched and crop_meta_matched:
            strength = "moderate"
        else:
            strength = "weak"

        sufficient = (
            (best_score >= min_xl_score)
            and (avg_top3 >= min_xl_avg3)
            and disease_matched
            and crop_meta_matched
            and has_ag_signal
        )
        if not sufficient:
            if best_score < min_xl_score:
                reasons.append(
                    f"Top cross-lingual similarity ({best_score:.2f}) is below threshold ({min_xl_score:.2f})."
                )
            elif avg_top3 < min_xl_avg3:
                reasons.append(
                    f"Average top-3 cross-lingual similarity ({avg_top3:.2f}) is below threshold ({min_xl_avg3:.2f})."
                )
            status = "insufficient"
        elif coverage >= 0.6 and avg_top3 >= max(min_xl_avg3 + 0.10, 0.55):
            status = "grounded"
        else:
            status = "partial"
            reasons.append(
                f"Cross-lingual semantic match ({lang}); lexical overlap ({int(coverage * 100)}%) is naturally low across scripts."
            )

        return EvidenceValidation(
            evidence_sufficient=sufficient,
            support_status=status,
            retrieval_strength=strength,
            evidence_coverage=coverage,
            crop_compatible=True,
            reasons=reasons,
        )

    # Unknown language: stay strictly conservative (never relax lexical overlap checks).
    # English ('en'): preserve exact existing behavior; only allow a low-lexical semantic rescue
    # when crop/disease/agricultural signal ALL pass AND similarity is exceptionally strong.
    low_lex_semantic_ok = (
        lang == "en"
        and getattr(analysis, "has_agricultural_signal", True)
        and disease_matched
        and crop_meta_matched
        and best_score >= 0.72
        and avg_top3 >= 0.60
    )

    if best_score >= max(min_confidence_score + 0.2, 0.55) and coverage >= 0.5 and disease_matched:
        strength = "strong"
    elif ((best_score >= min_confidence_score and coverage >= 0.25) or low_lex_semantic_ok) and disease_matched:
        strength = "moderate"
    else:
        strength = "weak"

    sufficient = (
        (best_score >= min_confidence_score)
        and disease_matched
        and crop_meta_matched
        and (coverage >= 0.25 or not q_terms or low_lex_semantic_ok)
    )

    if not sufficient:
        if best_score < min_confidence_score:
            reasons.append(f"Top retrieval relevance ({best_score:.2f}) is below threshold ({min_confidence_score:.2f}).")
        if lang == "unknown" and coverage < 0.25:
            reasons.append("Unknown query language; conservative lexical-overlap validation rejected low-overlap evidence.")
        elif q_terms and coverage < 0.25:
            reasons.append(f"Low query-term coverage ({int(coverage * 100)}%) across retrieved chunks.")
        status = "insufficient"
    elif coverage >= 0.6 and avg_top3 >= min_confidence_score:
        status = "grounded"
    else:
        status = "partial"
        reasons.append(f"Partial evidence coverage ({int(coverage * 100)}%); some aspects of the question may be missing.")

    return EvidenceValidation(
        evidence_sufficient=sufficient,
        support_status=status,
        retrieval_strength=strength,
        evidence_coverage=coverage,
        crop_compatible=True,
        reasons=reasons,
    )


def apply_dosage_guard(answer: str, evidence_text: str) -> Tuple[str, List[str]]:
    """
    Deterministic post-generation safety guardrail flagging specific chemical dosages,
    spray intervals, or PHIs that are NOT grounded verbatim in retrieved evidence.
    """
    warnings: List[str] = []
    if not answer:
        return answer, warnings
    ev_lower = re.sub(r"\s+", " ", evidence_text.lower())
    matches = DOSAGE_PATTERN.findall(answer)
    ungrounded: List[str] = []
    for m in matches:
        normalized_m = re.sub(r"\s+", " ", m.lower()).strip()
        if normalized_m and normalized_m not in ev_lower:
            ungrounded.append(m.strip())

    if ungrounded:
        warnings.append(
            f"Dosage guardrail flagged unverified chemical rate/interval claim(s): {', '.join(sorted(set(ungrounded)))}."
        )
        safety_banner = (
            "\n\n**Safety Warning (Dosage Guard):** One or more specific chemical rates or spray intervals "
            "could not be verified directly in the retrieved evidence. Do NOT apply pesticides based on unverified "
            "figures—confirm approved product labels with a local Ethiopian agricultural extension agent (DA)."
        )
        return answer + safety_banner, warnings
    return answer, warnings


def verify_citations(answer: str, chunks: List[RetrievedChunk], images: List[RetrievedImage]) -> List[str]:
    """Verify inline bracketed numeric citations like [1], [2] against the actual retrieved context size."""
    warnings: List[str] = []
    if not answer:
        return warnings
    max_valid = len(chunks)
    referenced = {int(m) for m in CITATION_INDEX_PATTERN.findall(answer)}
    invalid = sorted(idx for idx in referenced if idx < 1 or idx > max_valid)
    if invalid:
        warnings.append(
            f"Citation validator detected out-of-range source reference(s): {invalid} (valid range: 1..{max_valid})."
        )
    return warnings
