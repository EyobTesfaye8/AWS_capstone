from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.schemas.cv_input import CVResult
from app.schemas.rag_input import RAGResult
from app.schemas.weather_input import WeatherContext


class AgentInput(BaseModel):
    scan_id: str
    farm_id: str
    crop: str
    growth_stage: Optional[str] = None
    cv_result: CVResult
    rag_result: RAGResult
    weather: WeatherContext
    user_question: Optional[str] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AgentChatInput(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    crop: Optional[str] = None
    disease: Optional[str] = None
    prioritize_ethiopian: bool = True
    top_k: int = Field(default=5, ge=1, le=10)
    history: list[ChatTurn] = []
