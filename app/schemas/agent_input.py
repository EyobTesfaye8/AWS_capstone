
from typing import Optional
from pydantic import BaseModel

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
