from typing import Optional
from pydantic import BaseModel, Field


class AgentOutput(BaseModel):
    scan_id: str
    status: str
    diagnosis: Optional[str] = None
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    explanation: str
    recommendations: list[str] = []
    sources: list[str] = []
    warning: Optional[str] = None
    needs_expert_review: bool = False


class AgentCitation(BaseModel):
    source_title: str
    source_url: str = ""


class AgentChatOutput(BaseModel):
    reply: str
    sources: list[AgentCitation] = []
    used_rag_tool: bool = False
    rag_passage_count: int = 0
    provider: str = "rag"
    blocked_by_guardrail: bool = False
    warning: Optional[str] = None
