import { apiClient, resolveBackendUrl } from '../api/client';
import type {
  DocumentChunkItem,
  DocumentFilterParams,
  DocumentMetadata,
  DocumentPageItem,
  DocumentUploadPayload,
  ExtractedImageItem,
  ExtractedTableItem,
  ProcessingLogItem,
  ProcessingStatusResponse,
} from '../types/rag';

export const documentService = {
  async uploadDocument(
    payload: DocumentUploadPayload,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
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
        signal,
        onUploadProgress: (evt) => {
          if (onProgress && evt.total) {
            onProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      },
    );
    return data;
  },

  async bulkUploadDocuments(
    files: File[],
    metadata: Omit<DocumentUploadPayload, 'file' | 'title'>,
    onProgress?: (percent: number) => void,
  ): Promise<{ uploaded: DocumentMetadata[]; errors: { filename: string; error: string }[] }> {
    const formData = new FormData();
    files.forEach((file) => formData.append('files', file));
    formData.append('crop', metadata.crop);
    formData.append('document_type', metadata.document_type);
    if (metadata.disease) formData.append('disease', metadata.disease);
    formData.append('author', metadata.author);
    formData.append('publication_year', String(metadata.publication_year));
    formData.append('source_organization', metadata.source_organization);
    if (metadata.source_url) formData.append('source_url', metadata.source_url);
    if (metadata.license) formData.append('license', metadata.license);
    formData.append('keywords', JSON.stringify(metadata.keywords));
    formData.append('description', metadata.description);
    formData.append('auto_process', String(Boolean(metadata.auto_process)));

    const { data } = await apiClient.post<{
      uploaded: DocumentMetadata[];
      errors: { filename: string; error: string }[];
    }>('/api/v1/documents/bulk-upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (onProgress && evt.total) {
          onProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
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

  async reprocessDocument(
    documentId: string,
    options?: { chunk_size?: number; chunk_overlap?: number },
  ): Promise<ProcessingStatusResponse> {
    const { data } = await apiClient.post<ProcessingStatusResponse>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/reprocess`,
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

  async getDocumentText(documentId: string): Promise<DocumentPageItem[]> {
    const { data } = await apiClient.get<DocumentPageItem[]>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/text`,
    );
    return data;
  },

  async getDocumentImages(documentId: string): Promise<ExtractedImageItem[]> {
    const { data } = await apiClient.get<ExtractedImageItem[]>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/images`,
    );
    return data.map((img) => ({
      ...img,
      image_url: resolveBackendUrl(img.image_url) ?? null,
    }));
  },

  async getDocumentTables(documentId: string): Promise<ExtractedTableItem[]> {
    const { data } = await apiClient.get<ExtractedTableItem[]>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/tables`,
    );
    return data;
  },

  async getDocumentChunks(documentId: string): Promise<DocumentChunkItem[]> {
    const { data } = await apiClient.get<DocumentChunkItem[]>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/chunks`,
    );
    return data;
  },

  async getDocumentLogs(documentId: string): Promise<ProcessingLogItem[]> {
    const { data } = await apiClient.get<ProcessingLogItem[]>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/logs`,
    );
    return data;
  },

  async verifyImageLabel(
    imageId: string,
    payload: { verified_disease_label?: string; is_verified?: boolean; original_caption?: string },
  ): Promise<ExtractedImageItem> {
    const { data } = await apiClient.patch<ExtractedImageItem>(
      `/api/v1/assets/images/${encodeURIComponent(imageId)}`,
      payload,
    );
    return {
      ...data,
      image_url: resolveBackendUrl(data.image_url) ?? null,
    };
  },
};
