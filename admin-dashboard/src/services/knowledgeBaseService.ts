import { apiClient, getAdminClient } from '../api/client';
import type { VectorStoreStatistics } from '../types/rag';

export const knowledgeBaseService = {
  async getStats(): Promise<VectorStoreStatistics> {
    const { data } = await apiClient.get<VectorStoreStatistics>('/api/v1/admin/knowledge-base/stats');
    return data;
  },

  async getStatus(): Promise<{
    vector_store_backend: string;
    is_fallback: boolean;
    text_vectors: number;
    image_vectors: number;
    indexed_documents: number;
    processing_documents: number;
    failed_documents: number;
  }> {
    const { data } = await apiClient.get('/api/v1/admin/knowledge-base/status');
    return data;
  },

  async reindexAll(): Promise<{ queued_count: number; document_ids: string[] }> {
    const { data } = await getAdminClient().post('/api/v1/admin/knowledge-base/reindex');
    return data;
  },

  async rebuildEmbeddings(): Promise<{
    rebuilding_count: number;
    text_embedding_backend: string;
    image_embedding_backend: string;
  }> {
    const { data } = await getAdminClient().post('/api/v1/admin/knowledge-base/rebuild-embeddings');
    return data;
  },

  async removeDocumentVectors(documentId: string): Promise<{ removed_vectors: boolean; document_id: string }> {
    const { data } = await getAdminClient().delete(
      `/api/v1/admin/knowledge-base/documents/${encodeURIComponent(documentId)}/vectors`,
    );
    return data;
  },
};
