import { mockRagApi } from './mockApi';
import { realRagApi } from './ragApi';
import { loadSettings } from './settingsStorage';
import type {
  CropCategory,
  DashboardStatistics,
  DocumentFilterParams,
  DocumentMetadata,
  DocumentUploadPayload,
  ProcessingStatusResponse,
  RagQueryRequest,
  RagQueryResponse,
  VectorStoreStatistics,
} from '../types/rag';

function getActiveApi() {
  return loadSettings().use_mock_api ? mockRagApi : realRagApi;
}

export const ragService = {
  isMockMode(): boolean {
    return loadSettings().use_mock_api;
  },

  uploadDocument(
    payload: DocumentUploadPayload,
    onProgress?: (percent: number) => void,
  ): Promise<DocumentMetadata> {
    return getActiveApi().uploadDocument(payload, onProgress);
  },

  listDocuments(filters?: DocumentFilterParams): Promise<DocumentMetadata[]> {
    return getActiveApi().listDocuments(filters);
  },

  getDocument(documentId: string): Promise<DocumentMetadata> {
    return getActiveApi().getDocument(documentId);
  },

  deleteDocument(documentId: string): Promise<{ deleted: boolean; document_id: string }> {
    return getActiveApi().deleteDocument(documentId);
  },

  processDocument(
    documentId: string,
    options?: { chunk_size?: number; chunk_overlap?: number },
  ): Promise<ProcessingStatusResponse> {
    return getActiveApi().processDocument(documentId, options);
  },

  getProcessingStatus(documentId: string): Promise<ProcessingStatusResponse> {
    return getActiveApi().getProcessingStatus(documentId);
  },

  getDashboardStatistics(): Promise<DashboardStatistics> {
    return getActiveApi().getDashboardStatistics();
  },

  getVectorStoreStatistics(): Promise<VectorStoreStatistics> {
    return getActiveApi().getVectorStoreStatistics();
  },

  queryRag(request: RagQueryRequest): Promise<RagQueryResponse> {
    return getActiveApi().queryRag(request);
  },

  queryRagWithImage(
    file: File,
    options?: { question?: string; crop?: CropCategory | 'all'; top_k?: number },
  ): Promise<RagQueryResponse> {
    return getActiveApi().queryRagWithImage(file, options);
  },
};
