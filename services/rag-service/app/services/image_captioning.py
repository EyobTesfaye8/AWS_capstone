from __future__ import annotations

import base64
from dataclasses import dataclass
from pathlib import Path

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)

CAPTION_SYSTEM_PROMPT = (
    "You are an agricultural vision assistant documenting research PDF figures and farmer plant photos. "
    "Return two clearly separated sections:\n"
    "VISUAL OBSERVATIONS: Describe only directly visible plant parts, lesions, spots, color changes, "
    "pests, charts, or diagram elements. Never invent hidden details.\n"
    "POSSIBLE DISEASE INTERPRETATIONS: Suggest cautious possibilities only as UNVERIFIED hypotheses "
    "to be checked against scientific text or by an agronomist. Never present a diagnosis as certain."
)


@dataclass
class ImageCaptionResult:
    visual_observations: str
    possible_disease_interpretation: str
    combined_description: str
    status: str  # generated | vlm_unavailable | error
    provider: str


def _parse_vlm_sections(text: str) -> tuple[str, str]:
    upper = text.upper()
    obs_idx = upper.find("VISUAL OBSERVATIONS")
    pos_idx = upper.find("POSSIBLE DISEASE")

    if obs_idx != -1 and pos_idx != -1 and pos_idx > obs_idx:
        obs_part = text[obs_idx:pos_idx].split(":", 1)[-1].strip()
        pos_part = text[pos_idx:].split(":", 1)[-1].strip()
        return obs_part, pos_part
    return text.strip(), "Unverified AI description — requires agronomic review."


class ImageCaptioningService:
    """
    Generates structured VLM descriptions separating direct visual observations
    from unverified possible disease interpretations.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.provider = settings.vlm_provider.lower()
        self.base_url = settings.vlm_base_url.rstrip("/")
        self.api_key = settings.vlm_api_key
        self.model = settings.vlm_model

    @property
    def is_configured(self) -> bool:
        if self.provider == "disabled":
            return False
        if self.provider == "openai_compatible":
            return bool(self.base_url and self.api_key and self.model)
        if self.provider == "ollama":
            return bool(self.base_url and self.model)
        return False

    def describe_image(
        self,
        image_path: Path | str,
        original_caption: str = "",
        nearby_text: str = "",
    ) -> ImageCaptionResult:
        if not self.is_configured:
            return ImageCaptionResult(
                visual_observations="",
                possible_disease_interpretation="",
                combined_description="",
                status="vlm_unavailable",
                provider=self.provider,
            )

        path = Path(image_path)
        if not path.exists():
            return ImageCaptionResult(
                visual_observations="",
                possible_disease_interpretation="",
                combined_description="",
                status="error",
                provider=self.provider,
            )

        mime = "image/png" if path.suffix.lower() == ".png" else "image/jpeg"
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        user_prompt = (
            f"Original scientific caption (if any): {original_caption or 'None'}\n"
            f"Nearby PDF text (if any): {nearby_text[:400] or 'None'}\n"
            "Describe this agricultural image objectively."
        )

        try:
            if self.provider == "openai_compatible":
                headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
                payload = {
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": CAPTION_SYSTEM_PROMPT},
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": user_prompt},
                                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
                            ],
                        },
                    ],
                    "max_tokens": 350,
                }
                with httpx.Client(timeout=45.0) as client:
                    resp = client.post(f"{self.base_url}/chat/completions", headers=headers, json=payload)
                    resp.raise_for_status()
                    content = resp.json()["choices"][0]["message"]["content"]
            else:
                # Ollama /api/generate
                payload = {
                    "model": self.model,
                    "prompt": f"{CAPTION_SYSTEM_PROMPT}\n\n{user_prompt}",
                    "images": [b64],
                    "stream": False,
                }
                with httpx.Client(timeout=60.0) as client:
                    resp = client.post(f"{self.base_url}/api/generate", json=payload)
                    resp.raise_for_status()
                    content = resp.json().get("response", "")

            obs, possible = _parse_vlm_sections(content)
            return ImageCaptionResult(
                visual_observations=obs,
                possible_disease_interpretation=possible,
                combined_description=content.strip(),
                status="generated",
                provider=self.provider,
            )
        except Exception as exc:
            logger.warning("VLM captioning failed for %s: %s", path, exc)
            return ImageCaptionResult(
                visual_observations="",
                possible_disease_interpretation="",
                combined_description="",
                status="error",
                provider=self.provider,
            )
