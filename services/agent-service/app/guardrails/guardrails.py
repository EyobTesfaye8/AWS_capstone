"""Safety guardrails for both scan assessments and direct specialist chat."""

import os
from dataclasses import dataclass, field
from typing import Optional

from app.schemas.cv_input import CVResult
from app.schemas.rag_input import RAGResult
from app.service.rag_tool import normalize_condition

CONFIDENCE_THRESHOLD = float(os.getenv("AGENT_CONFIDENCE_THRESHOLD", "0.70"))
RELEVANCE_THRESHOLD = float(os.getenv("AGENT_RELEVANCE_THRESHOLD", "0.50"))

CHEMICAL_SAFETY_TERMS = (
    "pesticide dosage",
    "chemical dosage",
    "mix chemicals",
    "mix pesticide",
    "how much pesticide",
    "chemical mixing",
    "spray concentration",
    "pesticide concentration",
    "how much chemical",
    "exact ml per",
    "grams per liter",
)

GREETING_WORDS = {
    "hi", "hello", "hey", "selam", "good morning",
    "good afternoon", "good evening", "hi there", "hello there",
    "thanks", "thank you",
}


@dataclass
class GuardrailResult:
    decision: str
    reasons: list[str] = field(default_factory=list)
    max_confidence: Optional[float] = None


def is_greeting(message: Optional[str]) -> bool:
    if not message:
        return False
    cleaned = message.strip().lower().rstrip("!.,?")
    return cleaned in GREETING_WORDS


def contains_unsafe_chemical_request(text: Optional[str]) -> bool:
    if not text:
        return False
    lowered = text.lower()
    return any(term in lowered for term in CHEMICAL_SAFETY_TERMS)


def check_guardrails(
    cv_result: CVResult,
    rag_result: RAGResult,
    user_question: Optional[str] = None,
) -> GuardrailResult:
    # 1. Image quality check
    if not cv_result.quality_passed:
        return GuardrailResult(
            decision="request_rescan",
            reasons=[cv_result.quality_issue or "Image quality check failed."],
        )

    # 2. Ensure CV produced at least one prediction
    if not cv_result.predictions:
        return GuardrailResult(
            decision="ask_for_more_information",
            reasons=["No disease predictions were found."],
        )

    # 3. Confidence safety gate
    top_prediction = max(cv_result.predictions, key=lambda p: p.confidence)
    max_confidence = top_prediction.confidence

    if max_confidence < CONFIDENCE_THRESHOLD:
        return GuardrailResult(
            decision="expert_review",
            reasons=["Disease prediction confidence is below the 0.70 safety threshold."],
            max_confidence=max_confidence,
        )

    # 4. Relevance check on retrieved RAG passages (healthy crops can proceed lightly)
    relevant_passages = [p for p in rag_result.passages if p.relevance_score >= RELEVANCE_THRESHOLD]
    if top_prediction.category.lower() != "healthy" and not relevant_passages:
        return GuardrailResult(
            decision="insufficient_evidence",
            reasons=["No sufficiently relevant agricultural knowledge was retrieved."],
            max_confidence=max_confidence,
        )

    # 5. Disease mention check — normalize CV taxonomy labels ("Corn_Common_Rust" -> "common rust")
    if top_prediction.category.lower() != "healthy":
        normalized_disease = (normalize_condition(top_prediction.label) or top_prediction.label).lower()
        disease_tokens = [t for t in normalized_disease.split() if len(t) > 2]
        disease_supported = any(
            normalized_disease in p.text.lower()
            or (disease_tokens and all(tok in p.text.lower() for tok in disease_tokens))
            for p in relevant_passages
        )
        if not disease_supported:
            return GuardrailResult(
                decision="expert_review",
                reasons=[
                    "Retrieved passages do not explicitly mention the predicted disease. Further verification is required."
                ],
                max_confidence=max_confidence,
            )

    # 6. Flag pesticide dosage or chemical-mixing requests
    if contains_unsafe_chemical_request(user_question):
        return GuardrailResult(
            decision="expert_review",
            reasons=[
                "Chemical-use question requires verified product guidance and qualified agricultural advice."
            ],
            max_confidence=max_confidence,
        )

    # 7. Passed safety checks
    return GuardrailResult(
        decision="allow",
        reasons=[
            "Image quality, prediction confidence, relevance, and disease grounding checks passed."
        ],
        max_confidence=max_confidence,
    )
