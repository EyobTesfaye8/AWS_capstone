from pydantic import BaseModel, Field


class Passage(BaseModel):
    chunk_id: str
    text: str
    source_title: str
    source_url: str = ""
    relevance_score: float = Field(ge=0.0, le=1.0)


class RAGResult(BaseModel):
    passages: list[Passage] = []
