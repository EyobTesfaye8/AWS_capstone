
from typing import Optional
from pydantic import BaseModel, Field


class AgentOutput(BaseModel):
    scan_id: str
    status: str
    diagnosis: Optional[str] = None
    confidence: Optional[float] = Field(
        default=None, ge=0.0, le=1.0
    )
    explanation: str
    recommendations: list[str] = []
    sources: list[str] = []
    warning: Optional[str] = None
    needs_expert_review: bool = False
