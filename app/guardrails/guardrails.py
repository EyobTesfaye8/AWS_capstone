from pydantic import BaseModel

from app.schemas.cv_input import CVResult
from app.schemas.rag_input import RAGResult


CONFIDENCE_THRESHOLD = 0.70
RELEVANCE_THRESHOLD = 0.50


class GuardrailResult(BaseModel):
    decision: str
    reasons: list[str]
    max_confidence: float | None = None


def check_guardrails(
    cv_result: CVResult,
    rag_result: RAGResult,
    user_question: str | None = None,
) -> GuardrailResult:

    # 1. Check image quality
    if not cv_result.quality_passed:
        return GuardrailResult(
            decision="request_rescan",
            reasons=[
                cv_result.quality_issue or "Image quality check failed."
            ],
        )

    # 2. Check whether CV found any disease or issue
    if not cv_result.predictions:
        return GuardrailResult(
            decision="ask_for_more_information",
            reasons=["No disease predictions were found."],
        )

    # 3. Check prediction confidence
    max_confidence = max(
        prediction.confidence
        for prediction in cv_result.predictions
    )

    if max_confidence < CONFIDENCE_THRESHOLD:
        return GuardrailResult(
            decision="expert_review",
            reasons=["Disease prediction confidence is too low."],
            max_confidence=max_confidence,
        )

    # 4. Filter agricultural knowledge by relevance
    relevant_passages = [
        passage
        for passage in rag_result.passages
        if passage.relevance_score >= RELEVANCE_THRESHOLD
    ]

    if not relevant_passages:
        return GuardrailResult(
            decision="insufficient_evidence",
            reasons=[
                "No sufficiently relevant agricultural knowledge was retrieved."
            ],
            max_confidence=max_confidence,
        )

    # 5. Check whether retrieved knowledge mentions the predicted disease
    predicted_disease = cv_result.predictions[0].label.strip().lower()

    disease_supported = any(
        predicted_disease in passage.text.lower()
        for passage in relevant_passages
    )

    if not disease_supported:
        return GuardrailResult(
            decision="expert_review",
            reasons=[
                "Retrieved passages do not explicitly mention the predicted "
                "disease. Further verification is required."
            ],
            max_confidence=max_confidence,
        )

    # 6. Flag pesticide dosage or chemical-mixing questions
    if user_question:
        question = user_question.lower()

        chemical_safety_terms = [
            "pesticide dosage",
            "chemical dosage",
            "mix chemicals",
            "mix pesticide",
            "how much pesticide",
            "chemical mixing",
            "spray concentration",
            "pesticide concentration",
            "how much chemical",
        ]

        if any(term in question for term in chemical_safety_terms):
            return GuardrailResult(
                decision="expert_review",
                reasons=[
                    "Chemical-use question requires verified product guidance "
                    "and qualified agricultural advice."
                ],
                max_confidence=max_confidence,
            )

    # 7. Initial checks passed
    return GuardrailResult(
        decision="allow",
        reasons=[
            "Image quality, prediction confidence, relevance, and disease "
            "name checks passed. This does not confirm the diagnosis."
        ],
        max_confidence=max_confidence,
    )