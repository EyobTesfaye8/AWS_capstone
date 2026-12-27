export type CropCategory = 'tomato' | 'maize' | 'potato' | 'pepper' | 'apple';

export type DocumentType =
  | 'disease_management'
  | 'pest_management'
  | 'treatment'
  | 'prevention'
  | 'agricultural_research'
  | 'crop_production'
  | 'scientific_journal'
  | 'extension_manual';

export type ProcessingStatus = 'UPLOADED' | 'PROCESSING' | 'INDEXED' | 'FAILED';

export type PipelineStageKey =
  | 'uploaded'
  | 'pdf_extraction'
  | 'text_processing'
  | 'image_extraction'
  | 'chunking'
  | 'embedding_generation'
  | 'chromadb_indexing'
  | 'completed';

export interface PipelineStageState {
  key: PipelineStageKey;
  label: string;
  status: 'pending' | 'active' | 'completed' | 'failed';
  duration_ms?: number;
  detail?: string;
}

export interface DocumentMetadata {
  id: string;
  title: string;
  filename: string;
  crop: CropCategory;
  document_type: DocumentType;
  disease?: string | null;
  author: string;
  publication_year: number;
  source_organization: string;
  source_url?: string | null;
  license?: string | null;
  keywords: string[];
  description: string;
  storage_path: string;
  file_size_bytes: number;
  page_count: number;
  is_ethiopian_source?: boolean;
  source_reliability?: number;
  upload_date: string;
  updated_at: string;
  status: ProcessingStatus;
  chunk_count: number;
  image_count: number;
  table_count?: number;
  ocr_page_count?: number;
  embedding_count: number;
  processing_time_ms?: number | null;
  error_message?: string | null;
  pdf_url?: string | null;
  local_preview_url?: string;
}

export interface DocumentUploadPayload {
  file: File;
  title: string;
  crop: CropCategory;
  document_type: DocumentType;
  disease?: string;
  author: string;
  publication_year: number;
  source_organization: string;
  source_url?: string;
  license?: string;
  keywords: string[];
  description: string;
  auto_process?: boolean;
}

export interface DocumentPageItem {
  page_number: number;
  text_content: string;
  ocr_text?: string | null;
  is_ocr: boolean;
  extraction_method: string;
  char_count: number;
  section_titles: string[];
  figure_captions: string[];
  rendered_page_path?: string | null;
}

export interface ExtractedImageItem {
  id: string;
  document_id: string;
  original_pdf_filename: string;
  page_number: number;
  image_path: string;
  image_url?: string | null;
  crop: CropCategory;
  figure_number?: string | null;
  original_caption: string;
  nearby_text: string;
  visual_observations: string;
  possible_disease_interpretation: string;
  ai_description: string;
  caption_status: string;
  verified_disease_label?: string | null;
  is_verified: boolean;
  width: number;
  height: number;
  extraction_method: string;
}

export interface ExtractedTableItem {
  id: string;
  document_id: string;
  page_number: number;
  title: string;
  headers: string[];
  rows: string[][];
  searchable_text: string;
  json_path?: string | null;
  crop: CropCategory;
  disease?: string | null;
}

export interface DocumentChunkItem {
  chunk_id: string;
  document_id: string;
  modality: string;
  crop: CropCategory;
  disease?: string | null;
  page_number: number;
  section_title: string;
  is_ocr: boolean;
  is_ethiopian_source: boolean;
  linked_asset_id?: string | null;
  text: string;
  token_count: number;
}

export interface ProcessingLogItem {
  id: number;
  document_id: string;
  stage: string;
  level: string;
  message: string;
  created_at: string;
}

export interface DocumentFilterParams {
  search?: string;
  crop?: CropCategory | 'all';
  document_type?: DocumentType | 'all';
  status?: ProcessingStatus | 'all';
  sort_by?: 'upload_date_desc' | 'upload_date_asc' | 'title_asc' | 'title_desc';
}

export interface ProcessingStatusResponse {
  document_id: string;
  document_title: string;
  crop: CropCategory;
  status: ProcessingStatus;
  current_stage: PipelineStageKey;
  progress_percent: number;
  processing_time_ms: number;
  chunk_size: number;
  chunk_overlap: number;
  text_embedding_model: string;
  image_embedding_model: string;
  error_message?: string;
  updated_at: string;
  stages: PipelineStageState[];
}

export interface DashboardStatistics {
  total_documents: number;
  total_chunks: number;
  total_images: number;
  total_tables?: number;
  total_indexed_documents: number;
  failed_documents: number;
  total_embeddings: number;
  documents_by_crop: { crop: CropCategory; label: string; count: number; indexed: number }[];
  documents_by_type: { type: DocumentType; label: string; count: number }[];
  processing_activity: { date: string; uploaded: number; indexed: number; failed: number }[];
  indexing_status: { status: ProcessingStatus; label: string; count: number }[];
  recent_documents: DocumentMetadata[];
}

export interface VectorCollectionInfo {
  name: 'agricultural_text' | 'agricultural_images';
  modality: 'text' | 'image';
  total_vectors: number;
  embedding_model: string;
  embedding_backend?: string;
  is_fallback?: boolean;
  vector_dimensions: number;
  distance_metric: 'cosine' | 'l2' | 'ip';
  last_indexed_at: string;
}

export interface VectorChunkRecord {
  chunk_id: string;
  document_id: string;
  document_title: string;
  collection: 'agricultural_text' | 'agricultural_images';
  crop: CropCategory;
  document_type: DocumentType;
  disease?: string | null;
  page_number: number;
  section?: string;
  source: string;
  modality?: string;
  text: string;
  image_caption?: string;
  image_path?: string;
  token_count?: number;
  is_ocr?: boolean;
  is_ethiopian_source?: boolean;
  created_at: string;
}

export interface MigrationStatusSummary {
  status: string;
  updated_at?: string | null;
  text_index?: string | null;
  image_index?: string | null;
  text_migrated?: number;
  text_skipped?: number;
  text_failed?: number;
  image_migrated?: number;
  image_skipped?: number;
  image_failed?: number;
  dry_run?: boolean;
  error?: string | null;
}

export interface VectorStoreStatistics {
  vector_store_backend?: string;
  is_fallback?: boolean;
  connected?: boolean | null;
  vector_counts_available?: boolean;
  text_index_name?: string | null;
  image_index_name?: string | null;
  text_dimension?: number | null;
  image_dimension?: number | null;
  migration_status?: MigrationStatusSummary | null;
  last_error?: string | null;
  total_text_vectors: number;
  total_image_vectors: number;
  indexed_document_count: number;
  last_indexing_time: string;
  chunk_config: {
    chunk_size: number;
    chunk_overlap: number;
  };
  collections: VectorCollectionInfo[];
  sample_chunks: VectorChunkRecord[];
  crop_distribution?: { crop: string; count: number }[];
  disease_distribution?: { disease: string; count: number }[];
  ocr_provider?: string;
  ocr_available?: boolean;
  vlm_configured?: boolean;
  llm_provider?: string;
}

export interface RagRetrievedChunk {
  chunk_id: string;
  document_id: string;
  document_title: string;
  crop: CropCategory;
  document_type: DocumentType;
  page_number: number;
  section?: string;
  score: number;
  content: string;
  source_url?: string;
}

export interface RagRetrievedImage {
  image_id: string;
  document_id: string;
  document_title: string;
  crop: CropCategory;
  page_number: number;
  caption: string;
  image_path: string;
  related_text: string;
  score: number;
  thumbnail_url?: string;
  figure_number?: string | null;
  disease?: string | null;
  retrieval_method?: string | null;
  embedding_model?: string | null;
}

export interface RagQueryAnalysis {
  language?: string;
  intent?: string;
  is_dosage_query?: boolean;
  detected_crops?: string[];
  detected_diseases?: string[];
  scientific_names?: string[];
  crop_mismatch?: boolean;
  mismatch_warning?: string | null;
}

export interface RagHealthResponse {
  status: string;
  service: string;
  environment: string;
  vector_store: {
    backend: string;
    is_fallback: boolean;
    connected?: boolean | null;
    text_index?: string | null;
    image_index?: string | null;
    text_namespace?: string | null;
    image_namespace?: string | null;
    text_dimension?: number | null;
    image_dimension?: number | null;
    text_vectors: number | null;
    image_vectors: number | null;
    error?: string | null;
    migration?: MigrationStatusSummary | null;
  };
  embeddings: {
    text_backend: string;
    text_model: string;
    text_is_fallback: boolean;
    image_backend: string;
    image_model: string;
    image_is_fallback: boolean;
  };
  ocr: {
    provider: string;
    available: boolean;
  };
  retrieval: {
    bm25_enabled: boolean;
    reranker_backend: string;
    reranker_is_fallback: boolean;
    exclude_references: boolean;
  };
  vlm_configured: boolean;
  llm_provider: string;
}

export interface TextToImageSearchResponse {
  query: string;
  backend: string;
  is_fallback: boolean;
  results: RagRetrievedImage[];
}

export interface RagQueryRequest {
  question: string;
  crop?: CropCategory | 'all';
  disease?: string;
  document_id?: string;
  top_k?: number;
  include_images?: boolean;
}

export interface RagQueryResponse {
  query_id: string;
  mode: 'text' | 'image' | 'multimodal';
  question: string;
  crop_filter: CropCategory | 'all';
  generated_answer: string;
  possible_disease?: string | null;
  evidence_sufficient?: boolean;
  ethiopian_evidence_count?: number;
  international_evidence_count?: number;
  generation_mode?: string;
  text_embedding_backend?: string;
  image_embedding_backend?: string;
  confidence: number;
  latency_ms: number;
  retrieved_chunks: RagRetrievedChunk[];
  retrieved_images: RagRetrievedImage[];
  citations?: string[];
  disclaimer?: string;
  is_mock?: boolean;
  retrieval_strength?: string;
  support_status?: string;
  evidence_coverage?: number;
  crop_compatible?: boolean;
  mismatch_warning?: string | null;
  reranker_backend?: string;
  dense_hits_count?: number;
  lexical_hits_count?: number;
  evidence_reasons?: string[];
  guardrail_warnings?: string[];
  query_analysis?: RagQueryAnalysis | null;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'agronomist';
}

export interface AppSettings {
  api_base_url: string;
  use_mock_api: boolean;
  chunk_size: number;
  chunk_overlap: number;
  max_upload_size_mb: number;
  text_embedding_model: string;
  image_embedding_model: string;
  vision_caption_model: string;
}
