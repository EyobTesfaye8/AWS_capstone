import type {
  CropCategory,
  DocumentType,
  PipelineStageKey,
  ProcessingStatus,
} from '../types/rag';

export const CROP_CATEGORIES: {
  value: CropCategory;
  label: string;
  scientificName: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  folderName: string;
}[] = [
  {
    value: 'tomato',
    label: 'Tomato',
    scientificName: 'Solanum lycopersicum',
    color: '#dc2626',
    badgeBg: 'bg-red-50',
    badgeText: 'text-red-700',
    folderName: 'tomato',
  },
  {
    value: 'maize',
    label: 'Maize',
    scientificName: 'Zea mays',
    color: '#d97706',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    folderName: 'maize',
  },
  {
    value: 'potato',
    label: 'Potato',
    scientificName: 'Solanum tuberosum',
    color: '#7c3aed',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
    folderName: 'potato',
  },
  {
    value: 'pepper',
    label: 'Pepper',
    scientificName: 'Capsicum annuum',
    color: '#059669',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    folderName: 'pepper',
  },
  {
    value: 'apple',
    label: 'Apple',
    scientificName: 'Malus domestica',
    color: '#2563eb',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    folderName: 'apple',
  },
];

export const DOCUMENT_TYPES: {
  value: DocumentType;
  label: string;
  folderName: string;
}[] = [
  { value: 'disease_management', label: 'Disease Management', folderName: 'disease' },
  { value: 'pest_management', label: 'Pest Management', folderName: 'pest' },
  { value: 'treatment', label: 'Treatment', folderName: 'treatment' },
  { value: 'prevention', label: 'Prevention', folderName: 'prevention' },
  { value: 'agricultural_research', label: 'Agricultural Research', folderName: 'research' },
  { value: 'crop_production', label: 'Crop Production', folderName: 'production' },
  { value: 'scientific_journal', label: 'Scientific Journal', folderName: 'journal' },
  { value: 'extension_manual', label: 'Extension Manual', folderName: 'extension' },
];

export const PROCESSING_STAGES: {
  key: PipelineStageKey;
  label: string;
  description: string;
}[] = [
  { key: 'uploaded', label: 'Uploaded', description: 'PDF validated and stored on backend.' },
  {
    key: 'pdf_extraction',
    label: 'PDF Extraction',
    description: 'Extract pages, tables, captions, and metadata (PyMuPDF / Docling).',
  },
  {
    key: 'text_processing',
    label: 'Text Processing',
    description: 'Clean headers, footers, ligatures, and normalize text.',
  },
  {
    key: 'image_extraction',
    label: 'Image Extraction',
    description: 'Extract figures to crop folders and generate VLM captions.',
  },
  {
    key: 'chunking',
    label: 'Chunking',
    description: 'LangChain recursive splitting (1000 chars, 150 overlap).',
  },
  {
    key: 'embedding_generation',
    label: 'Embedding Generation',
    description: 'Encode text with BAAI/bge-m3 and images with CLIP / SigLIP.',
  },
  {
    key: 'chromadb_indexing',
    label: 'ChromaDB Indexing',
    description: 'Upsert vectors into agricultural_text and agricultural_images.',
  },
  {
    key: 'completed',
    label: 'Completed',
    description: 'Document status marked INDEXED in PostgreSQL.',
  },
];

export const STATUS_META: Record<
  ProcessingStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  UPLOADED: {
    label: 'Uploaded',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-400',
  },
  PROCESSING: {
    label: 'Processing',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClass: 'bg-amber-500 animate-pulse',
  },
  INDEXED: {
    label: 'Indexed',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  FAILED: {
    label: 'Failed',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
    dotClass: 'bg-red-500',
  },
};

export function getCropMeta(crop: CropCategory) {
  return CROP_CATEGORIES.find((c) => c.value === crop) ?? CROP_CATEGORIES[0];
}

export function getDocumentTypeMeta(type: DocumentType) {
  return DOCUMENT_TYPES.find((t) => t.value === type) ?? DOCUMENT_TYPES[0];
}

export function buildExpectedStoragePath(crop: CropCategory, type: DocumentType, filename: string) {
  const cropFolder = getCropMeta(crop).folderName;
  const typeFolder = getDocumentTypeMeta(type).folderName;
  const safeName = filename.trim() || '<document.pdf>';
  return `knowledge_base/${cropFolder}/${typeFolder}/${safeName}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const API_ENDPOINT_DOCS: {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  purpose: string;
  backendStatus: 'Live (FastAPI)';
}[] = [
  {
    method: 'GET',
    path: '/health',
    purpose: 'Report active embedding models (BGE-M3, SigLIP), reranker, vector store, OCR, and LLM status.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/documents/upload',
    purpose: 'Multipart upload of PDF + metadata, store in crop/type directory, persist in DB.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'GET',
    path: '/api/v1/documents',
    purpose: 'List knowledge base documents with optional search, crop, type, status, and sort filters.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'GET',
    path: '/api/v1/documents/{document_id}',
    purpose: 'Fetch full document metadata and processing stats.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'DELETE',
    path: '/api/v1/documents/{document_id}',
    purpose: 'Remove PDF file, DB record, extracted images, and vectors.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/documents/{document_id}/process',
    purpose: 'Trigger or retry the 8-stage multimodal ingestion & embedding pipeline.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'GET',
    path: '/api/v1/documents/{document_id}/status',
    purpose: 'Poll current pipeline stage, progress percentage, timings, and errors.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'GET',
    path: '/api/v1/admin/dashboard/stats',
    purpose: 'Aggregate counts, distributions by crop/type, processing activity, and recent uploads.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'GET',
    path: '/api/v1/admin/knowledge-base/stats',
    purpose: 'Report vector collection sizes, active models, dimensions, and sample chunks/metadata.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/rag/query',
    purpose: 'Run multilingual BGE-M3 + BM25 + language-aware CrossEncoder + hybrid RRF image retrieval.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/rag/image-query',
    purpose: 'Run SigLIP image-to-image search + caption-bridge text retrieval.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/rag/multimodal-query',
    purpose: 'Run combined text + plant image RRF retrieval with safety guardrails.',
    backendStatus: 'Live (FastAPI)',
  },
  {
    method: 'POST',
    path: '/api/v1/search/text-to-image',
    purpose: 'Direct SigLIP shared-space text-to-image search returning matching PDF figures.',
    backendStatus: 'Live (FastAPI)',
  },
];
