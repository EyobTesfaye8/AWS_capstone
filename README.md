# AI-Powered Agricultural Intelligence Platform

Repository scaffolding derived from the Software Requirements Specification (SRS).
All source and configuration files are intentionally empty placeholders ready for team implementation.

## Architecture Overview (6 Layers)

1. **Client Layer (`frontend/`)** — Flutter Android app serving Farmers (mobile-first crop scan, bounding-box diagnosis view, citations, follow-up Q&A, scan history), Agronomists (escalated triage queue, review resolution, regional outbreak analytics, protocol search), and Admins (user & RAG document management, system metrics).
2. **Core Backend & Data Layer (`services/backend/`)** — Express.js + TypeScript REST API handling JWT authentication, RBAC, farm/scan persistence (PostgreSQL), weather lookups (Open-Meteo / OpenWeatherMap), S3 image storage, microservice orchestration, and spatial-temporal outbreak analytics / risk alerts.
3. **Computer Vision Service (`services/cv-service/`)** — FastAPI + OpenCV + PyTorch/TensorFlow service for image quality validation (blur, exposure, resolution, size/format) and crop disease/pest/deficiency detection with confidence scores and bounding boxes.
4. **RAG Knowledge Service (`services/rag-service/`)** — FastAPI + LangChain + ChromaDB + sentence-transformers service for ingesting verified agronomic guides/papers with metadata and retrieving top-k cited passages.
5. **Agentic AI & Safety Layer (`services/agent-service/`)** — FastAPI + LangGraph + Guardrails AI + Gemini/Bedrock service synthesizing CV findings, RAG passages, and weather context into cited treatment plans, handling scoped Q&A, and enforcing confidence (`>= 0.70`) & dosage/scope safety guardrails.
6. **Cloud Infrastructure & Deployment (`infra/` + root Compose files)** — Docker, Docker Compose, and Terraform modules for AWS (VPC, EC2, RDS PostgreSQL, S3, Amazon Bedrock IAM).

## Team Ownership Mapping

| Member | Responsibility | Primary Path |
| :--- | :--- | :--- |
| Member 1 | Computer Vision & Image Validation | `services/cv-service/` |
| Member 2 | RAG Knowledge Base & Citations | `services/rag-service/` |
| Member 3 | AI Agent & Guardrails | `services/agent-service/` |
| Member 4 | Core Backend & Database | `services/backend/` |
| Member 5 | Farmer & Agronomist Android App (Flutter) | `frontend/` |
| Member 6 | Cloud Deployment & Infrastructure | `infra/`, `docker-compose*.yml` |

## Directory Structure

- `.github/workflows/` — CI/CD workflow definitions
- `contracts/` — Shared OpenAPI specification and inter-service JSON schemas (CV, RAG, Agent)
- `docs/` — Architecture notes, API contracts, and capstone demo verification guide
- `services/cv-service/` — Python FastAPI image quality validator & CV detector
- `services/rag-service/` — Python FastAPI document ingestion & ChromaDB vector retriever
- `services/agent-service/` — Python FastAPI LangGraph agent & Guardrails safety engine
- `services/backend/` — Node.js Express TypeScript REST API, PostgreSQL migrations/seeds, and services
- `frontend/` — Flutter Android application (`android/`, `lib/core/`, `lib/features/`, `test/`, `assets/`)
- `infra/` — Docker configs, Nginx reverse proxy, Terraform AWS modules, and deployment scripts

## Capstone Demo Acceptance Scenarios

1. **Image Quality Rejection** — Blurry or dark image returns immediate retake prompt before inference/treatment.
2. **High-Confidence Diagnosis** — Clear diseased leaf returns bounding boxes, label, weather-aware steps, and clickable citations.
3. **Follow-Up Q&A** — Scoped follow-up question produces grounded answer tied to active scan and weather context.
4. **Low-Confidence Escalation** — Ambiguous image sets `needs_expert_escalation = true`, withholds dosage advice, and queues for triage.
5. **Agronomist Resolution** — Agronomist reviews escalated case, submits verified note/diagnosis, and updates farmer history.
6. **Outbreak Analytics** — Multiple scans update regional outbreak charts and trigger a proactive risk alert.
