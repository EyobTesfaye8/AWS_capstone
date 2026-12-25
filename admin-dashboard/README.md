# Linked Farm — Multimodal RAG Admin Dashboard

React + Vite + TypeScript + Tailwind CSS administration dashboard for managing the **Linked Farm** agricultural Retrieval-Augmented Generation (RAG) knowledge base across **Tomato, Maize, Potato, Pepper, and Apple**.

> **Integration Note:** This app lives in `AWS_capstone/admin-dashboard/` alongside the existing Flutter Android app (`frontend/`), Express API (`services/backend/`), and Python microservices (`services/rag-service/`, `services/cv-service/`). No existing Flutter or backend files were modified or removed.

## Features

- **Dashboard Overview** — 6 KPI cards, documents-by-crop chart, documents-by-type chart, processing activity timeline, indexing status breakdown, and recent uploads table.
- **Upload Documents** — Single or multi-PDF drag-and-drop with PDF type/size validation, crop & document-type classification, bibliographic metadata, keywords, target backend path preview, progress bars, and optional auto-processing.
- **Document Library** — Search, crop/type/status filters, sorting, metadata inspection modal, PDF preview modal, delete confirmation, and reprocess trigger.
- **Crop Categories** — Visual directory overview of `knowledge_base/<crop>/<type>/` across all 5 crops.
- **Processing Pipeline** — Live polling monitor for all 8 stages (Uploaded → PDF Extraction → Text Processing → Image Extraction → Chunking → Embedding Generation → ChromaDB Indexing → Completed) with error details and Retry.
- **Vector Database** — Collection statistics (`agricultural_text` and `agricultural_images`), embedding models, vector dimensions, and expandable chunk metadata inspector.
- **RAG Testing** — Text and sample-image retrieval interface displaying generated answers and retrieved source evidence (chunks + matching figures + page numbers) separately.
- **Settings & API Contracts** — Switch between Mock API mode and live FastAPI URL (`VITE_API_BASE_URL`), tune chunking parameters (default `1000` / `150`), and inspect endpoint status.
- **Auth-Ready Routing** — Protected admin routes with sign-in/sign-out flow ready to connect to FastAPI JWT authentication.

## Quick Start

```bash
cd AWS_capstone/admin-dashboard
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`.

### Production Build & Typecheck

```bash
npm run typecheck
npm run build
npm run preview
```

## Environment Variables

Copy `.env.example` to `.env`:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Base URL for the FastAPI RAG service (no trailing slash). |
| `VITE_USE_MOCK_API` | `true` | Uses the separated local mock API (`src/api/mockApi.ts`) when `true`. Set `false` to call FastAPI directly via Axios (`src/api/ragApi.ts`). |
| `VITE_MAX_UPLOAD_SIZE_MB` | `50` | Client-side maximum PDF upload size in MB. |

Never place API keys or backend secrets in frontend `.env` files.

## Mock API vs. Live FastAPI Backend

Mock data is strictly separated from the real Axios client:

- `src/api/client.ts` — Centralized Axios instance using `VITE_API_BASE_URL` and Bearer token interceptor.
- `src/api/ragApi.ts` — Real REST calls against the proposed `/api/v1/*` contracts (never silently fakes success on error).
- `src/api/mockData.ts` & `src/api/mockApi.ts` — Local testing layer seeded with metadata matching the 7 real PDFs found in `rag/data/`.
- `src/api/service.ts` — Runtime router selecting mock or live mode based on settings.

### Proposed Backend Endpoints (To Implement in `services/rag-service/`)

All files in `services/rag-service/app/` are currently empty placeholders. Implement these FastAPI endpoints with CORS enabled for `http://localhost:5173`:

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/v1/documents/upload` | Multipart PDF + metadata upload, organize into `knowledge_base/<crop>/<type>/`, save record in PostgreSQL. |
| `GET` | `/api/v1/documents` | List documents with optional `search`, `crop`, `document_type`, `status`, and `sort_by` query params. |
| `GET` | `/api/v1/documents/{document_id}` | Fetch full metadata and stats for one document (include `pdf_url` to stream original PDF). |
| `DELETE` | `/api/v1/documents/{document_id}` | Delete PDF, extracted images, PostgreSQL metadata, and ChromaDB vectors. |
| `POST` | `/api/v1/documents/{document_id}/process` | Trigger or retry the 8-stage ingestion pipeline (`chunk_size`, `chunk_overlap`). |
| `GET` | `/api/v1/documents/{document_id}/status` | Return current stage, progress percentage, elapsed duration, stage array, and error details. |
| `GET` | `/api/v1/dashboard/statistics` | Return KPI totals, distributions by crop/type, processing activity, indexing status, and recent uploads. |
| `GET` | `/api/v1/vectorstore/statistics` | Return `agricultural_text` & `agricultural_images` collection stats plus sample chunks and metadata. |
| `POST` | `/api/v1/rag/query` | Run `BAAI/bge-m3` text retrieval + optional matching figures + grounded answer generation. |
| `POST` | `/api/v1/rag/query-image` | Run CLIP/SigLIP image similarity retrieval against `agricultural_images` and related text chunks. |

## Recommended Multimodal Pipeline (Backend Responsibilities)

Do **not** run PDF parsing, VLM captioning, or embedding inference in React. FastAPI should execute:

1. Validate and store PDFs in `knowledge_base/<crop>/<type>/`.
2. Extract text, images, tables, figure captions, and page numbers via PyMuPDF or Docling.
3. Clean extracted text.
4. Chunk with LangChain (`chunk_size=1000`, `chunk_overlap=150`) preserving document ID, crop, type, page, section, and source.
5. Save extracted figures to crop-specific image directories (store file paths in metadata, not binaries in ChromaDB).
6. Generate image descriptions with a vision-language model.
7. Generate text embeddings (`BAAI/bge-m3`) and image embeddings (CLIP or SigLIP).
8. Store vectors in ChromaDB collections `agricultural_text` and `agricultural_images`.
9. Update document status to `INDEXED` in PostgreSQL.

## Folder Structure

```text
admin-dashboard/
├── .env.example
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── api/           # client.ts, ragApi.ts, mockApi.ts, mockData.ts, service.ts, settingsStorage.ts
    ├── components/    # AppLayout, Badges, ConfirmDialog, Logo, Modal, ProtectedRoute, StatCard, StateViews
    ├── constants/     # domain.ts (crops, doc types, pipeline stages, endpoint docs, formatters)
    ├── context/       # AuthContext, SettingsContext, ToastContext
    ├── hooks/         # useAsyncData
    ├── pages/         # Dashboard, Upload, Library, Crops, Pipeline, VectorDB, RagTesting, Settings, Login
    ├── types/         # rag.ts
    ├── App.tsx
    ├── index.css
    └── main.tsx
```
