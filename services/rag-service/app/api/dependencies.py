from __future__ import annotations

from functools import lru_cache
from typing import Optional

from fastapi import Header, HTTPException

from app.core.config import get_settings
from app.services.rag_pipeline import RagPipelineOrchestrator


@lru_cache(maxsize=1)
def get_pipeline() -> RagPipelineOrchestrator:
    """Singleton orchestrator shared across FastAPI route handlers."""
    return RagPipelineOrchestrator()


def require_admin_access(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    """
    Optional API-key guard for destructive/admin write endpoints.
    When ADMIN_API_KEY is unset (local dev), requests proceed normally.
    When ADMIN_API_KEY is set, require a matching X-API-Key or Bearer token.
    """
    expected = get_settings().admin_api_key.strip()
    if not expected:
        return
    if x_api_key and x_api_key.strip() == expected:
        return
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
        if token == expected:
            return
    raise HTTPException(status_code=401, detail="Invalid or missing admin API key.")
