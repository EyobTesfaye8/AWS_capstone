"""Local Ollama provider (preserved from Member 3's ollama_service.py)."""

import os
from langchain_ollama import ChatOllama
from langchain_core.messages import SystemMessage, HumanMessage


def get_ollama_model():
    return ChatOllama(
        model=os.getenv("OLLAMA_MODEL", "qwen3:0.6b"),
        base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
        temperature=0.2,
    )


def ask_agricultural_ai(
    crop: str,
    disease: str,
    confidence: float,
    weather: dict,
    passages: list[str],
    user_question: str = "",
) -> str:
    llm = get_ollama_model()

    system_prompt = """
You are a cautious agricultural AI assistant.

Rules:
- Give only a preliminary assessment, never a confirmed diagnosis.
- Use the CV prediction and supplied agricultural passages as evidence.
- Do not invent symptoms, causes, or disease facts.
- If evidence is limited, clearly explain that.
- Do not invent sources or citations.
- Consider weather only when relevant.
- Provide safe general recommendations.
- Never recommend pesticide dosage or chemical mixing.
- Recommend agricultural expert review when evidence is weak.
- Use simple farmer-friendly language.
"""

    human_prompt = f"""
Crop: {crop}
CV prediction: {disease}
CV confidence score: {confidence}
Weather data: {weather}
Retrieved agricultural knowledge passages: {passages}
Farmer's question: {user_question or "No additional question provided."}
"""

    response = llm.invoke([
        SystemMessage(content=system_prompt),
        HumanMessage(content=human_prompt),
    ])
    return str(response.content)
