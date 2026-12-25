# Linked Farm — Multimodal Agricultural RAG Service

Production-oriented FastAPI backend implementing multimodal document ingestion, separate text & visual vector storage, Reciprocal Rank Fusion (RRF) hybrid retrieval, and grounded citation-preserving answers for **Tomato, Maize, Potato, Pepper, and Apple**.

> Lives inside the existing monorepo at `AWS_capstone/services/rag-service/` and integrates cleanly with both the React Admin Dashboard (`AWS_capstone/admin-dashboard/`) and the Express backend (`AWS_capstone/services/backend/`).

## Architecture

- **PDF Validation & Storage** (`app/services/pdf_loader.py`): SHA-256 duplicate prevention, magic-byte & PyMuPDF validation, preserves original PDFs under `storage/original_pdfs/<crop>/<type>/`.
- **Multimodal Extraction**
  - `app/services/text_extractor.py`: Digital text, font-based headings, lists, figure captions, image references (PyMuPDF + optional Docling).
  - `app/services/image_extractor.py`: Embedded images + full-page rendering for visual diagrams and scanned pages.
  - `app/services/table_extractor.py`: Structured header/row extraction saved as JSON + searchable text.
  - `app/services/ocr_service.py`: Optional PaddleOCR / Tesseract OCR with explicit provenance (`is_ocr=True`) and honest runtime availability reporting.
- **Image Understanding** (`app/services/image_captioning.py`): Configurable VLM separating direct visual observations from unverified possible disease interpretations. Never presents AI captions as verified diagnoses.
- **Chunking** (`app/services/text_chunking.py`): LangChain `RecursiveCharacterTextSplitter` (default `1000` chars / `150` overlap) plus separate table and caption chunks preserving page, section, crop, disease, OCR, and Ethiopian-source metadata.
- **Separate Embedding Pipelines**
  - `app/services/text_embedding.py`: `BAAI/bge-m3` (with explicit `local-hash-fallback` when PyTorch/sentence-transformers are absent).
  - `app/services/image_embedding.py`: `SigLIP` / `CLIP` (with explicit `local-visual-histogram-fallback` when PyTorch/transformers are absent).
- **Vector Store** (`app/services/vector_store.py`): Separate collections `agricultural_text` and `agricultural_images` using persistent ChromaDB (with an explicit persistent NumPy+JSON fallback when `chromadb` is unavailable on the current Python version).
- **Retrieval & Hybrid RRF** (`app/services/retrieval.py`): Reciprocal Rank Fusion so text and image similarity scores are never mixed directly across incompatible embedding spaces. Prioritizes Ethiopian agricultural guidance (`EIAR`, `ATA`, `MoA`, Ethiopian universities).
- **Grounded RAG Synthesis** (`app/services/rag_pipeline.py`): Configurable LLM provider (`openai_compatible` / `ollama`) or deterministic extractive evidence mode. Explicitly distinguishes Ethiopian vs. international evidence, refuses to invent chemical dosages, and states when evidence is insufficient.
- **Metadata Database** (`app/models/document.py`, `app/database/session.py`): SQLAlchemy 2 ORM targeting **PostgreSQL** (`DATABASE_URL=postgresql+psycopg://...`) with SQLite default for local development.

## API Endpoints

### Document Management & Admin Review
- `POST /api/v1/documents/upload` — Multipart PDF upload + metadata (duplicate SHA-256 rejection)
- `GET /api/v1/documents` — Search, filter by crop/type/disease/status, sort
- `GET /api/v1/documents/{document_id}` — Document metadata
- `PATCH /api/v1/documents/{document_id}` — Admin metadata/crop/disease correction
- `DELETE /api/v1/documents/{document_id}` — Deletes PDF, extracted assets, DB records, and vectors
- `POST /api/v1/documents/{document_id}/process` — Start/retry 8-stage pipeline (`run_sync=true` supported)
- `GET /api/v1/documents/{document_id}/status` — Live stage progress & timings
- `GET /api/v1/documents/{document_id}/assets` — Pages, OCR output, extracted images, tables
- `GET /api/v1/documents/{document_id}/chunks` — Inspect text/table/caption chunks
- `GET /api/v1/documents/{document_id}/pdf` — Stream original PDF
- `GET /api/v1/assets/images/{image_id}` — Serve extracted image
- `PATCH /api/v1/assets/images/{image_id}` — Verify/correct disease label or caption

### RAG, Search & Analytics
- `POST /api/v1/rag/query` — Text-based retrieval & grounded answer
- `POST /api/v1/rag/image-query` (alias: `POST /api/v1/rag/query-image`) — Image-based retrieval
- `POST /api/v1/rag/multimodal-query` — Hybrid RRF (text + image)
- `POST /api/v1/search/text` — Vector search over `agricultural_text`
- `POST /api/v1/search/image` — Visual search over `agricultural_images`
- `GET /api/v1/crops` & `GET /api/v1/diseases` — Crop/disease taxonomy
- `GET /api/v1/dashboard/statistics` — Admin dashboard KPIs & charts
- `GET /api/v1/vectorstore/statistics` — Collection stats & chunk samples
- `GET /health` — Service & active backend/fallback diagnostics

### Express Backend Compatibility
- `GET /protocols` and `POST /ingest` (matches `services/backend/src/services/rag-client.service.ts`)

## Quick Start

```powershell
cd "D:\my project\FarmPlant\AWS_capstone\services\rag-service"
copy .env.example .env
# Using the existing repo venv:
..\..\rag\venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

API docs: `http://localhost:8000/docs`

### Ingest the 7 Real Repository PDFs (`rag/data/`)

```powershell
..\..\rag\venv\Scripts\python.exe scripts/ingest_corpus.py
```

### Run Tests

```powershell
..\..\rag\venv\Scripts\python.exe -m pytest -v
```

### Enable Full Production ML Models (Python 3.11–3.13 Recommended)

Install the optional packages commented in `requirements.txt` (`chromadb`, `sentence-transformers`, `torch`, `transformers`, `docling`, `pytesseract`/`paddleocr`, `psycopg[binary]`) and set:

```env
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/linkedfarm_rag
VECTOR_STORE_BACKEND=chromadb
TEXT_EMBEDDING_BACKEND=bge-m3
IMAGE_EMBEDDING_BACKEND=siglip
OCR_PROVIDER=auto
VLM_PROVIDER=openai_compatible
LLM_PROVIDER=openai_compatible
```
