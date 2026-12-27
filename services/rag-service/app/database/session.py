from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    """SQLAlchemy declarative base for metadata tables."""


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def _ensure_sqlite_parent(database_url: str) -> None:
    if database_url.startswith("sqlite:///"):
        raw_path = database_url.replace("sqlite:///", "", 1)
        if raw_path and raw_path != ":memory:":
            Path(raw_path).parent.mkdir(parents=True, exist_ok=True)


def configure_database(database_url: str | None = None) -> Engine:
    """Create or reconfigure the SQLAlchemy engine and session factory."""
    global _engine, _SessionLocal
    url = database_url or get_settings().database_url
    _ensure_sqlite_parent(url)

    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    _engine = create_engine(url, connect_args=connect_args, pool_pre_ping=True, future=True)
    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    return _engine


def get_engine() -> Engine:
    if _engine is None:
        return configure_database()
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    if _SessionLocal is None:
        configure_database()
    assert _SessionLocal is not None
    return _SessionLocal


def _ensure_sqlite_columns(engine: Engine) -> None:
    """Idempotently add newly introduced columns to existing local SQLite databases."""
    if not str(engine.url).startswith("sqlite"):
        return
    inspector = inspect(engine)
    additions: dict[str, list[tuple[str, str]]] = {
        "rag_documents": [
            ("diseases", "JSON NOT NULL DEFAULT '[]'"),
            ("embedding_model", "VARCHAR(160)"),
        ],
        "rag_extracted_images": [
            ("embedding_model", "VARCHAR(160)"),
        ],
        "rag_text_chunks": [
            ("is_reference", "BOOLEAN NOT NULL DEFAULT 0"),
            ("diseases", "JSON NOT NULL DEFAULT '[]'"),
            ("parent_chunk_id", "VARCHAR(160)"),
            ("embedding_model", "VARCHAR(160)"),
        ],
    }
    with engine.begin() as conn:
        for table_name, cols in additions.items():
            if not inspector.has_table(table_name):
                continue
            existing = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_ddl in cols:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def init_db(database_url: str | None = None) -> None:
    """Create all ORM tables if they do not exist and apply additive SQLite migrations."""
    from app.models import document as _models  # noqa: F401

    engine = configure_database(database_url) if database_url else get_engine()
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns(engine)


def dispose_db() -> None:
    """Dispose the active SQLAlchemy engine (useful on shutdown and Windows test cleanup)."""
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
        _engine = None
    _SessionLocal = None


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy session."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
