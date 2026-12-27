import { apiClient, resolveBackendUrl } from '../api/client';
import type {
  CropCategory,
  RagHealthResponse,
  RagQueryRequest,
  RagQueryResponse,
  TextToImageSearchResponse,
} from '../types/rag';

function normalizeResponse(data: RagQueryResponse): RagQueryResponse {
  return {
    ...data,
    retrieved_images: (data.retrieved_images || []).map((img) => ({
      ...img,
      thumbnail_url: resolveBackendUrl(img.thumbnail_url),
    })),
  };
}

export const ragQueryService = {
  async getHealth(): Promise<RagHealthResponse> {
    const { data } = await apiClient.get<RagHealthResponse>('/health');
    return data;
  },

  async searchTextToImage(request: RagQueryRequest): Promise<TextToImageSearchResponse> {
    const payload = {
      query: request.question,
      crop: request.crop && request.crop !== 'all' ? request.crop : undefined,
      disease: request.disease || undefined,
      document_id: request.document_id || undefined,
      top_k: request.top_k ?? 5,
    };
    const { data } = await apiClient.post<TextToImageSearchResponse>(
      '/api/v1/search/text-to-image',
      payload,
    );
    return {
      ...data,
      results: (data.results || []).map((img) => ({
        ...img,
        thumbnail_url: resolveBackendUrl(img.thumbnail_url),
      })),
    };
  },

  async queryText(request: RagQueryRequest): Promise<RagQueryResponse> {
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
    return normalizeResponse(data);
  },

  async queryImage(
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
    return normalizeResponse(data);
  },

  async queryMultimodal(
    question: string,
    file: File,
    options?: { crop?: CropCategory | 'all'; top_k?: number },
  ): Promise<RagQueryResponse> {
    const formData = new FormData();
    formData.append('question', question);
    formData.append('image', file);
    if (options?.crop && options.crop !== 'all') formData.append('crop', options.crop);
    if (options?.top_k) formData.append('top_k', String(options.top_k));
    formData.append('prioritize_ethiopian', 'true');

    const { data } = await apiClient.post<RagQueryResponse>('/api/v1/rag/multimodal-query', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return normalizeResponse(data);
  },
};
