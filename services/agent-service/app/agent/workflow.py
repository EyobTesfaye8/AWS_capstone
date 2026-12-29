"""LangGraph assessment workflow + direct RAG-as-tool Specialist chat."""

import os
from typing import Optional, TypedDict

from langgraph.graph import END, START, StateGraph

from app.guardrails.guardrails import (
    GuardrailResult,
    RELEVANCE_THRESHOLD,
    check_guardrails,
    contains_unsafe_chemical_request,
    is_greeting,
)
from app.schemas.agent_input import AgentChatInput, AgentInput
from app.schemas.agent_output import AgentChatOutput, AgentCitation, AgentOutput
from app.schemas.rag_input import RAGResult
from app.service.rag_tool import (
    dedupe_citations,
    normalize_condition,
    normalize_crop,
    query_rag_answer,
    search_rag_passages,
)


class AgentState(TypedDict):
    input_data: AgentInput
    guardrail_result: Optional[GuardrailResult]
    output: Optional[AgentOutput]


def _provider_mode() -> str:
    # Supported: "rag" (default, zero extra AWS config), "bedrock", "ollama", "none"
    return os.getenv("AGENT_LLM_PROVIDER", "rag").strip().lower()


def _ensure_rag_passages_node(state: AgentState) -> dict:
    """Call RAG as a tool automatically when caller sends empty passages."""
    input_data = state["input_data"]
    if input_data.rag_result.passages or not input_data.cv_result.predictions:
        return {}

    top = max(input_data.cv_result.predictions, key=lambda p: p.confidence)
    norm_crop = normalize_crop(input_data.crop)
    norm_cond = normalize_condition(top.label) or top.label
    query = f"{norm_crop or input_data.crop} {norm_cond} {input_data.user_question or ''}".strip()
    fetched = search_rag_passages(
        query=query,
        crop=norm_crop,
        condition=norm_cond,
        top_k=5,
    )
    if not fetched:
        return {}

    updated = input_data.model_copy(update={"rag_result": RAGResult(passages=fetched)})
    return {"input_data": updated}


def guardrails_node(state: AgentState) -> dict:
    input_data = state["input_data"]
    result = check_guardrails(
        cv_result=input_data.cv_result,
        rag_result=input_data.rag_result,
        user_question=input_data.user_question,
    )
    return {"guardrail_result": result}


def assessment_node(state: AgentState) -> dict:
    input_data = state["input_data"]
    best_prediction = max(input_data.cv_result.predictions, key=lambda p: p.confidence)
    norm_crop = normalize_crop(input_data.crop) or input_data.crop
    norm_label = normalize_condition(best_prediction.label) or best_prediction.label

    relevant_passages = [
        p for p in input_data.rag_result.passages if p.relevance_score >= RELEVANCE_THRESHOLD
    ]
    citations = dedupe_citations(
        [{"source_title": p.source_title, "source_url": p.source_url} for p in relevant_passages]
    )
    sources = [
        f"{c['source_title']} - {c['source_url']}" if c["source_url"] else c["source_title"]
        for c in citations
    ]

    explanation = (
        f"The computer vision model detected **{norm_label}** on **{norm_crop}** "
        f"({round(best_prediction.confidence * 100)}% model confidence). "
        "This is a preliminary assessment aligned with our agricultural reference guides."
    )
    recommendations = [
        "Compare the observed leaf symptoms with the cited Ethiopian and FAO references.",
        "Monitor the affected field closely and note whether symptoms spread after rain or high humidity.",
        "Follow integrated pest management practices and confirm with a local agricultural expert before applying chemical treatments.",
    ]
    llm_warning: Optional[str] = None
    provider = _provider_mode()

    if provider == "bedrock" and relevant_passages:
        try:
            from app.service.bedrock_service import generate_assessment

            explanation = generate_assessment(
                crop=norm_crop,
                prediction=norm_label,
                confidence=best_prediction.confidence,
                weather=input_data.weather.model_dump(),
                passages=[p.model_dump() for p in relevant_passages],
                user_question=input_data.user_question,
            )
        except Exception as exc:
            llm_warning = f"Bedrock LLM unavailable ({type(exc).__name__}); returned safe grounded summary."
    elif provider == "rag" and relevant_passages:
        try:
            question = input_data.user_question or (
                f"Provide concise symptoms, prevention, and safe management guidance for {norm_label} "
                f"on {norm_crop} in Ethiopia."
            )
            rag_res = query_rag_answer(
                question=question,
                crop=norm_crop,
                disease=norm_label,
                top_k=5,
                prioritize_ethiopian=True,
            )
            if rag_res.get("generated_answer"):
                explanation = str(rag_res["generated_answer"]).strip()
            rag_cits = dedupe_citations(
                list(rag_res.get("citations") or []),
                list(rag_res.get("retrieved_chunks") or []),
            )
            if rag_cits:
                sources = [
                    f"{c['source_title']} - {c['source_url']}" if c["source_url"] else c["source_title"]
                    for c in rag_cits
                ]
        except Exception as exc:
            llm_warning = f"RAG LLM unavailable ({type(exc).__name__}); returned safe grounded summary."
    elif provider == "ollama" and relevant_passages:
        try:
            from app.service.ollama_service import ask_agricultural_ai

            formatted_passages = [
                f"Source: {p.source_title}\nURL: {p.source_url}\nEvidence: {p.text}"
                for p in relevant_passages
            ]
            explanation = ask_agricultural_ai(
                crop=norm_crop,
                disease=norm_label,
                confidence=best_prediction.confidence,
                weather=input_data.weather.model_dump(),
                passages=formatted_passages,
                user_question=input_data.user_question or "",
            )
        except Exception as exc:
            llm_warning = f"Ollama LLM unavailable ({type(exc).__name__}); returned safe grounded summary."

    warning = (
        "AI-generated preliminary assessment — verify with a local agricultural expert before chemical treatment."
    )
    if llm_warning:
        warning = f"{warning} {llm_warning}"

    return {
        "output": AgentOutput(
            scan_id=input_data.scan_id,
            status="preliminary",
            diagnosis=norm_label,
            confidence=best_prediction.confidence,
            explanation=explanation,
            recommendations=recommendations,
            sources=sources,
            warning=warning,
            needs_expert_review=False,
        )
    }


def blocked_node(state: AgentState) -> dict:
    input_data = state["input_data"]
    result = state["guardrail_result"]

    status_map = {
        "request_rescan": "rescan_required",
        "ask_for_more_information": "insufficient_information",
        "expert_review": "review",
        "insufficient_evidence": "insufficient_evidence",
    }
    explanation_map = {
        "request_rescan": "The submitted crop image did not pass quality checks. Please retake a clearer photo in daylight.",
        "ask_for_more_information": "The system could not identify a usable disease prediction. Please scan a clearer leaf close-up.",
        "expert_review": "This scan needs verification by a qualified agricultural specialist before taking treatment action.",
        "insufficient_evidence": "Available reference guides do not yet cover this condition strongly enough for a reliable assessment.",
    }
    decision = result.decision if result else "expert_review"
    reasons = " ".join(result.reasons) if result else ""

    return {
        "output": AgentOutput(
            scan_id=input_data.scan_id,
            status=status_map.get(decision, "review"),
            explanation=explanation_map.get(decision, "Unable to provide an automated assessment safely."),
            warning=reasons or None,
            needs_expert_review=(decision == "expert_review"),
        )
    }


def route_after_guardrails(state: AgentState) -> str:
    return "assessment" if state["guardrail_result"].decision == "allow" else "blocked"


builder = StateGraph(AgentState)
builder.add_node("fetch_rag", _ensure_rag_passages_node)
builder.add_node("guardrails", guardrails_node)
builder.add_node("assessment", assessment_node)
builder.add_node("blocked", blocked_node)

builder.add_edge(START, "fetch_rag")
builder.add_edge("fetch_rag", "guardrails")
builder.add_conditional_edges(
    "guardrails",
    route_after_guardrails,
    {"assessment": "assessment", "blocked": "blocked"},
)
builder.add_edge("assessment", END)
builder.add_edge("blocked", END)

agricultural_agent = builder.compile()


def run_agent(input_data: AgentInput) -> AgentOutput:
    result = agricultural_agent.invoke(
        {"input_data": input_data, "guardrail_result": None, "output": None}
    )
    return result["output"]


def run_specialist_chat(chat_in: AgentChatInput) -> AgentChatOutput:
    """Direct conversational agent that invokes RAG as a tool and keeps safety guardrails."""
    # 1. Warm greeting shortcut
    if is_greeting(chat_in.message):
        return AgentChatOutput(
            reply=(
                "Hello! I'm your **Agri Intelligence AI Research Assistant**. "
                "Ask me anything about crop diseases, Ethiopian resistant varieties, symptom differentiation, "
                "IPM practices, or safe treatment timing — I'll pull verified evidence from our RAG library."
            ),
            provider="agent-router",
        )

    # 2. Chemical dosage safety guardrail
    if contains_unsafe_chemical_request(chat_in.message):
        return AgentChatOutput(
            reply=(
                "For farmer safety, I cannot prescribe specific pesticide dosages, mixing ratios, or spray "
                "concentrations. Please follow the registered product label instructions and consult a "
                "certified local agronomist or Ethiopian extension Development Agent (DA)."
            ),
            blocked_by_guardrail=True,
            provider="guardrails",
            warning="Blocked unsafe chemical dosage/mixing request.",
        )

    norm_crop = normalize_crop(chat_in.crop)
    norm_disease = normalize_condition(chat_in.disease)

    # Keep the RAG retrieval query concise and anchored on crop/disease when provided —
    # prepending multi-turn history text drags down cross-encoder reranker scores.
    rag_parts = []
    msg_lower = chat_in.message.lower()
    if norm_crop and norm_crop.lower() not in msg_lower:
        rag_parts.append(norm_crop)
    if norm_disease and norm_disease.lower() not in msg_lower:
        rag_parts.append(norm_disease)
    rag_prefix = f"{' '.join(rag_parts)}: " if rag_parts else ""
    rag_question = f"{rag_prefix}{chat_in.message.strip()}"

    # 3. Call RAG as a tool for evidence passages
    passages = search_rag_passages(
        query=rag_question,
        crop=norm_crop,
        condition=norm_disease,
        top_k=chat_in.top_k,
    )
    citations_raw = [{"source_title": p.source_title, "source_url": p.source_url} for p in passages]

    provider = _provider_mode()
    if provider == "bedrock":
        try:
            from app.service.bedrock_service import chat_with_bedrock

            reply = chat_with_bedrock(
                message=chat_in.message,
                passages=[p.model_dump() for p in passages],
                history=[t.model_dump() for t in chat_in.history],
                crop=norm_crop,
                disease=norm_disease,
            )
            cits = [AgentCitation(**c) for c in dedupe_citations(citations_raw)]
            return AgentChatOutput(
                reply=reply,
                sources=cits,
                used_rag_tool=True,
                rag_passage_count=len(passages),
                provider="bedrock",
            )
        except Exception as exc:
            # Fall back to live RAG LLM cleanly if Bedrock isn't enabled in region
            fallback_warn = f"Bedrock unavailable ({type(exc).__name__}); answered via FarmPrint RAG LLM."
    else:
        fallback_warn = None

    # Default / fallback: call live RAG LLM reasoning endpoint
    try:
        rag_res = query_rag_answer(
            question=rag_question,
            crop=norm_crop,
            disease=norm_disease,
            top_k=chat_in.top_k,
            prioritize_ethiopian=chat_in.prioritize_ethiopian,
        )
        answer = str(rag_res.get("generated_answer") or "").strip()
        cits_list = dedupe_citations(
            list(rag_res.get("citations") or []) or citations_raw,
            list(rag_res.get("retrieved_chunks") or []),
        )
        return AgentChatOutput(
            reply=answer or "I checked the knowledge base but found insufficient evidence for that question.",
            sources=[AgentCitation(**c) for c in cits_list],
            used_rag_tool=True,
            rag_passage_count=len(passages) or len(rag_res.get("retrieved_chunks") or []),
            provider="rag",
            warning=fallback_warn,
        )
    except Exception as exc:
        if passages:
            bullets = "\n".join(f"- **{p.source_title}**: {p.text[:260]}..." for p in passages[:3])
            return AgentChatOutput(
                reply=f"Here are the most relevant reference excerpts I retrieved:\n\n{bullets}",
                sources=[AgentCitation(**c) for c in dedupe_citations(citations_raw)],
                used_rag_tool=True,
                rag_passage_count=len(passages),
                provider="rag-passages-only",
                warning=f"LLM synthesis temporarily unavailable ({type(exc).__name__}).",
            )
        return AgentChatOutput(
            reply="Unable to reach the knowledge base right now. Please try again shortly.",
            provider="fallback",
            warning=str(exc)[:160],
        )
