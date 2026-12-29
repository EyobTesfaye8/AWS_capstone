import os
from typing import TypedDict, Optional

from langgraph.graph import StateGraph, START, END

from app.schemas.agent_input import AgentInput
from app.schemas.agent_output import AgentOutput
from app.guardrails.guardrails import (
    check_guardrails,
    GuardrailResult,
)


class AgentState(TypedDict):
    input_data: AgentInput
    guardrail_result: Optional[GuardrailResult]
    output: Optional[AgentOutput]


# NODE 1: Run safety and evidence checks
def guardrails_node(state: AgentState) -> dict:
    input_data = state["input_data"]

    result = check_guardrails(
        cv_result=input_data.cv_result,
        rag_result=input_data.rag_result,
        user_question=input_data.user_question,
    )

    return {"guardrail_result": result}


# NODE 2: Produce an assessment using local LLM
def assessment_node(state: AgentState) -> dict:
    input_data = state["input_data"]

    best_prediction = max(
        input_data.cv_result.predictions,
        key=lambda prediction: prediction.confidence,
    )

    relevant_passages = [
        passage
        for passage in input_data.rag_result.passages
        if passage.relevance_score >= 0.50
    ]

    sources = [
        passage.source_title + " - " + passage.source_url
        for passage in relevant_passages
    ]

    explanation = (
        f"The computer vision model detected possible "
        f"{best_prediction.label} on {input_data.crop}. "
        "This is a preliminary prediction, not a confirmed diagnosis."
    )

    recommendations = [
        "Compare the observed crop symptoms with the retrieved agricultural references.",
        "Monitor the crop for changes and collect additional information if needed.",
        "Follow safe agricultural practices and consult a qualified local agricultural expert before treatment.",
    ]

    llm_warning = None

    # LLM is optional so unit tests can run without Ollama.
    use_llm = os.getenv("AGENT_USE_LLM", "false").lower() == "true"

    if use_llm:
        try:
            from app.service.ollama_service import ask_agricultural_ai

            weather = input_data.weather.model_dump()

            passages = [
                (
                    f"Source: {passage.source_title}\n"
                    f"URL: {passage.source_url}\n"
                    f"Evidence: {passage.text}"
                )
                for passage in relevant_passages
            ]

            explanation = ask_agricultural_ai(
                crop=input_data.crop,
                disease=best_prediction.label,
                confidence=best_prediction.confidence,
                weather=weather,
                passages=passages,
                user_question=input_data.user_question or "",
            )

        except Exception as exc:
            # Safe fallback if local model is unavailable.
            llm_warning = (
                "The AI language model was unavailable. "
                "A basic preliminary assessment is provided instead. "
                f"Error type: {type(exc).__name__}"
            )

    warning = (
        "This is an AI-generated preliminary assessment, "
        "not a confirmed diagnosis. Verify findings with "
        "a qualified agricultural expert before treatment."
    )

    if llm_warning:
        warning += " " + llm_warning

    output = AgentOutput(
        scan_id=input_data.scan_id,
        status="preliminary",
        diagnosis=best_prediction.label,
        confidence=best_prediction.confidence,
        explanation=explanation,
        recommendations=recommendations,
        sources=sources,
        warning=warning,
        needs_expert_review=False,
    )

    return {"output": output}


# NODE 3: Handle cases that fail guardrails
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
        "request_rescan": (
            "The submitted crop image did not pass quality checks. "
            "Please provide a clearer image for another assessment."
        ),
        "ask_for_more_information": (
            "The system could not identify a usable disease prediction. "
            "More crop information or another scan is needed."
        ),
        "expert_review": (
            "The system cannot safely provide a preliminary assessment "
            "without further verification. Please consult a qualified "
            "agricultural expert."
        ),
        "insufficient_evidence": (
            "The available agricultural knowledge is insufficient "
            "to support a reliable preliminary assessment."
        ),
    }

    explanation = explanation_map.get(
        result.decision,
        "The system cannot safely provide an assessment yet.",
    )

    output = AgentOutput(
        scan_id=input_data.scan_id,
        status=status_map.get(result.decision, "review"),
        explanation=explanation,
        warning=" ".join(result.reasons),
        needs_expert_review=(result.decision == "expert_review"),
    )

    return {"output": output}


# ROUTER: Choose the next node
def route_after_guardrails(state: AgentState) -> str:
    if state["guardrail_result"].decision == "allow":
        return "assessment"

    return "blocked"


# BUILD GRAPH
builder = StateGraph(AgentState)

builder.add_node("guardrails", guardrails_node)
builder.add_node("assessment", assessment_node)
builder.add_node("blocked", blocked_node)

builder.add_edge(START, "guardrails")

builder.add_conditional_edges(
    "guardrails",
    route_after_guardrails,
    {
        "assessment": "assessment",
        "blocked": "blocked",
    },
)

builder.add_edge("assessment", END)
builder.add_edge("blocked", END)

agricultural_agent = builder.compile()


# PUBLIC ENTRY POINT
def run_agent(input_data: AgentInput) -> AgentOutput:
    result = agricultural_agent.invoke(
        {
            "input_data": input_data,
            "guardrail_result": None,
            "output": None,
        }
    )

    return result["output"]