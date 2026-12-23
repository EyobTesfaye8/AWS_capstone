"""API router registration."""

from fastapi import APIRouter
from app.api.routes import health, predict, validate

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(validate.router)
api_router.include_router(predict.router)

