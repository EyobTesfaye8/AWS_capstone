from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field


class RagQueryRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1500)
    crop: Optional[str] = None
    disease: Optional[str] = None
    document_id: Optional[str] = None
    top_k: int = Field(default=5, ge=1, le=20)
    include_images: bool = True
    prioritize_ethiopian: bool = True


class TextSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1500)
    crop: Optional[str] = None
    disease: Optional[str] = None
    document_id: Optional[str] = None
    modality: Optional[Literal["text", "table", "image_caption"]] = None
    top_k: int = Field(default=5, ge=1, le=30)
