
from typing import Optional
from pydantic import BaseModel, Field


class WeatherContext(BaseModel):
    temperature_c: Optional[float] = None
    humidity_percent: Optional[float] = Field(default=None, ge=0, le=100)
    rainfall_probability: Optional[float] = Field(default=None, ge=0, le=100)
    source: Optional[str] = None
    observed_at: Optional[str] = None
