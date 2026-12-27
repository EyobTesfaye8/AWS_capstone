import { apiClient, resolveBackendUrl } from './client';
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

/**
 * Real Axios API integration wired to the FastAPI multimodal RAG backend.
 */
export const realRagApi = {
  async uploadDocument(
    payload: DocumentUploadPayload,
    onProgress?: (percent: number) => void,
  ): Promise<DocumentMetadata> {
    const formData = new FormData();
    formData.append('file', payload.file);
    formData.append('title', payload.title);
    formData.append('crop', payload.crop);
    formData.append('document_type', payload.document_type);
    if (payload.disease) formData.append('disease', payload.disease);
    formData.append('author', payload.author);
    formData.append('publication_year', String(payload.publication_year));
    formData.append('source_organization', payload.source_organization);
    if (payload.source_url) formData.append('source_url', payload.source_url);
    if (payload.license) formData.append('license', payload.license);
    formData.append('keywords', JSON.stringify(payload.keywords));
    formData.append('description', payload.description);
    formData.append('auto_process', String(Boolean(payload.auto_process)));

    const { data } = await apiClient.post<DocumentMetadata>(
      '/api/v1/documents/upload',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (onProgress && evt.total) {
            onProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      },
    );
    return data;
  },

  async listDocuments(filters?: DocumentFilterParams): Promise<DocumentMetadata[]> {
    const params: Record<string, string> = {};
    if (filters?.search) params.search = filters.search;
    if (filters?.crop && filters.crop !== 'all') params.crop = filters.crop;
    if (filters?.document_type && filters.document_type !== 'all') {
      params.document_type = filters.document_type;
    }
    if (filters?.status && filters.status !== 'all') params.status = filters.status;
    if (filters?.sort_by) params.sort_by = filters.sort_by;

    const { data } = await apiClient.get<DocumentMetadata[]>('/api/v1/documents', { params });
    return Array.isArray(data) ? data : [];
  },

  async getDocument(documentId: string): Promise<DocumentMetadata> {
    const { data } = await apiClient.get<DocumentMetadata>(
      `/api/v1/documents/${encodeURIComponent(documentId)}`,
    );
    return data;
  },

  async deleteDocument(documentId: string): Promise<{ deleted: boolean; document_id: string }> {
    const { data } = await apiClient.delete<{ deleted: boolean; document_id: string }>(
      `/api/v1/documents/${encodeURIComponent(documentId)}`,
    );
    return data;
  },

  async processDocument(
    documentId: string,
    options?: { chunk_size?: number; chunk_overlap?: number },
  ): Promise<ProcessingStatusResponse> {
    const { data } = await apiClient.post<ProcessingStatusResponse>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/process`,
      options ?? {},
    );
    return data;
  },

  async getProcessingStatus(documentId: string): Promise<ProcessingStatusResponse> {
    const { data } = await apiClient.get<ProcessingStatusResponse>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/status`,
    );
    return data;
  },

  async getDashboardStatistics(): Promise<DashboardStatistics> {
    const { data } = await apiClient.get<DashboardStatistics>('/api/v1/admin/dashboard/stats');
    return data;
  },

  async getVectorStoreStatistics(): Promise<VectorStoreStatistics> {
    const { data } = await apiClient.get<VectorStoreStatistics>('/api/v1/admin/knowledge-base/stats');
    return data;
  },

  async queryRag(request: RagQueryRequest): Promise<RagQueryResponse> {
    const payload = {
      question: request.question,
      crop: request.crop && request.crop !== 'all' ? request.crop : undefined,
      disease: request.disease || undefined,
      document_id: request.document_id || undefined,
      top_k: request.top_k ?? 5,
      include_images: request.include_images ?? true,
      prioritize_ethiopian: true,
    };
    const { data } = await apiClient.post<RagQueryResponse>('/api/v1/rag/query', payload);
    return {
      ...data,
      retrieved_images: (data.retrieved_images || []).map((img) => ({
        ...img,
        thumbnail_url: resolveBackendUrl(img.thumbnail_url),
      })),
    };
  },

  async queryRagWithImage(
    file: File,
    options?: { question?: string; crop?: CropCategory | 'all'; top_k?: number },
  ): Promise<RagQueryResponse> {
    const formData = new FormData();
    formData.append('image', file);
    if (options?.question) formData.append('question', options.question);
    if (options?.crop && options.crop !== 'all') formData.append('crop', options.crop);
    if (options?.top_k) formData.append('top_k', String(options.top_k));

    const { data } = await apiClient.post<RagQueryResponse>('/api/v1/rag/image-query', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return {
      ...data,
      retrieved_images: (data.retrieved_images || []).map((img) => ({
        ...img,
        thumbnail_url: resolveBackendUrl(img.thumbnail_url),
      })),
    };
  },
};
