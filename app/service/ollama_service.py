
import os

from langchain_ollama import ChatOllama
from langchain_core.messages import SystemMessage, HumanMessage


def get_ollama_model():
    """Create the local Ollama chat model."""

    return ChatOllama(
        model=os.getenv("OLLAMA_MODEL", "qwen3:0.6b"),
        base_url=os.getenv(
            "OLLAMA_BASE_URL",
            "http://localhost:11434"
        ),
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
    """Generate a preliminary agricultural assessment."""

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
- Clearly explain uncertainty.
- Use simple farmer-friendly language.
"""

    human_prompt = f"""
Analyze the following agricultural information carefully.

Crop: {crop}
CV prediction: {disease}
CV confidence score: {confidence}

Weather data:
{weather}

Retrieved agricultural knowledge passages:
{passages}

Farmer's question:
{user_question or "No additional question provided."}

Instructions:
1. Explain that the CV prediction is preliminary.
2. Use retrieved passages as primary evidence.
3. Do not invent symptoms, causes, treatments, or source details.
4. Do not claim weather data is missing.
5. Distinguish supplied evidence from uncertain information.
6. Give safe general recommendations.
7. Never provide pesticide dosage or chemical mixing instructions.
8. Recommend expert consultation if evidence is insufficient.
9. CV confidence is a model score, not proof that the disease is present.
10. Never say a disease is "likely affecting" the crop based on CV confidence alone.
11. If the retrieved passage is generic or lacks disease-specific evidence, explicitly say that a reliable assessment cannot yet be made.
12. Do not treat a source title or URL as proof of its contents.
Return a clear, farmer-friendly preliminary assessment.
"""

    response = llm.invoke([
        SystemMessage(content=system_prompt),
        HumanMessage(content=human_prompt),
    ])

    return response.content
