"""Structured logging configuration for cv-service."""

import logging
import sys


def setup_logging(level: str = "INFO") -> logging.Logger:
    """Configure root logger with consistent formatting for local and Docker logs."""
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    logging.basicConfig(
        level=numeric_level,
        format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
        stream=sys.stdout,
        force=True,
    )
    return logging.getLogger("cv-service")

