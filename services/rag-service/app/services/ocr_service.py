from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from app.core.config import get_settings
from app.core.logging import get_logger

logger = get_logger(__name__)


@dataclass
class OcrResult:
    text: str
    provider: str
    used_ocr: bool
    status: str  # ok | unavailable | skipped | error
    error: Optional[str] = None


class OcrService:
    """Supports Tesseract (pytesseract) and PaddleOCR for scanned agricultural PDFs."""

    def __init__(self, provider: str | None = None) -> None:
        self.requested_provider = (provider or get_settings().ocr_provider).lower()
        self._paddle_engine = None
        self._active_provider = self._detect_provider()

    def _detect_provider(self) -> str:
        if self.requested_provider == "disabled":
            return "disabled"

        def _has_tesseract() -> bool:
            try:
                import pytesseract  # type: ignore[import-not-found]
                pytesseract.get_tesseract_version()
                return True
            except Exception:
                return False

        def _has_paddle() -> bool:
            try:
                import paddleocr  # type: ignore[import-not-found]  # noqa: F401
                return True
            except Exception:
                return False

        if self.requested_provider == "tesseract":
            return "tesseract" if _has_tesseract() else "unavailable"
        if self.requested_provider == "paddleocr":
            return "paddleocr" if _has_paddle() else "unavailable"

        # auto
        if _has_paddle():
            return "paddleocr"
        if _has_tesseract():
            return "tesseract"
        return "unavailable"

    @property
    def active_provider(self) -> str:
        return self._active_provider

    @property
    def is_available(self) -> bool:
        return self._active_provider in {"tesseract", "paddleocr"}

    def extract_text(self, image_path: Path | str) -> OcrResult:
        """Run OCR on a rendered PDF page image. Honestly reports when no OCR engine is installed."""
        if self._active_provider == "disabled":
            return OcrResult(text="", provider="disabled", used_ocr=False, status="skipped")
        if self._active_provider == "unavailable":
            return OcrResult(
                text="",
                provider="unavailable",
                used_ocr=False,
                status="unavailable",
                error="Neither PaddleOCR nor Tesseract binary is installed in this runtime.",
            )

        path = Path(image_path)
        if not path.exists():
            return OcrResult(
                text="",
                provider=self._active_provider,
                used_ocr=False,
                status="error",
                error=f"Image not found for OCR: {path}",
            )

        try:
            if self._active_provider == "tesseract":
                import pytesseract  # type: ignore[import-not-found]
                from PIL import Image  # type: ignore[import-not-found]

                with Image.open(path) as img:
                    text = pytesseract.image_to_string(img) or ""
                return OcrResult(
                    text=text.strip(),
                    provider="tesseract",
                    used_ocr=bool(text.strip()),
                    status="ok",
                )

            # paddleocr
            if self._paddle_engine is None:
                from paddleocr import PaddleOCR  # type: ignore[import-not-found]

                self._paddle_engine = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
            raw_lines = self._paddle_engine.ocr(str(path), cls=True)
            extracted: list[str] = []
            for block in raw_lines or []:
                for item in block or []:
                    if len(item) >= 2 and isinstance(item[1], (list, tuple)) and item[1]:
                        extracted.append(str(item[1][0]))
            text = "\n".join(extracted).strip()
            return OcrResult(
                text=text,
                provider="paddleocr",
                used_ocr=bool(text),
                status="ok",
            )
        except Exception as exc:
            logger.warning("OCR failed on %s via %s: %s", path, self._active_provider, exc)
            return OcrResult(
                text="",
                provider=self._active_provider,
                used_ocr=False,
                status="error",
                error=str(exc),
            )
