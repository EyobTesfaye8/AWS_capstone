import {
  CROP_CATEGORIES,
  DOCUMENT_TYPES,
  buildExpectedStoragePath,
  getCropMeta,
  getDocumentTypeMeta,
} from '../constants/domain';
import type {
  CropCategory,
  DashboardStatistics,
  DocumentFilterParams,
  DocumentMetadata,
  DocumentUploadPayload,
  ProcessingStatusResponse,
  RagQueryRequest,
  RagQueryResponse,
  VectorChunkRecord,
  VectorStoreStatistics,
} from '../types/rag';
import {
  INITIAL_MOCK_CHUNKS,
  INITIAL_MOCK_DOCUMENTS,
  MOCK_RAG_IMAGES,
  STAGE_ORDER,
  buildStagesForState,
} from './mockData';
import { loadSettings } from './settingsStorage';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface ActiveSimulation {
  startedAt: number;
  stageDurationMs: number;
  documentId: string;
}

// In-memory state for mock testing (survives route navigation within a session).
let documents: DocumentMetadata[] = [...INITIAL_MOCK_DOCUMENTS];
let chunks: VectorChunkRecord[] = [...INITIAL_MOCK_CHUNKS];
const activeSimulations = new Map<string, ActiveSimulation>();

// Seed one active processing simulation for `doc-apple-001` so the pipeline page feels alive.
activeSimulations.set('doc-apple-001', {
  startedAt: Date.now() - 8000,
  stageDurationMs: 4500,
  documentId: 'doc-apple-001',
});

function syncSimulation(doc: DocumentMetadata): ProcessingStatusResponse {
  const settings = loadSettings();
  const sim = activeSimulations.get(doc.id);

  if (sim && doc.status === 'PROCESSING') {
    const elapsed = Date.now() - sim.startedAt;
    const rawStageIdx = Math.floor(elapsed / sim.stageDurationMs) + 1;
    const stageIdx = Math.min(rawStageIdx, STAGE_ORDER.length - 1);
    const currentStage = STAGE_ORDER[stageIdx];

    if (currentStage === 'completed') {
      activeSimulations.delete(doc.id);
      const estChunks = doc.chunk_count > 0 ? doc.chunk_count : Math.max(24, Math.round(doc.page_count * 2.1));
      const estImages = doc.image_count > 0 ? doc.image_count : Math.max(4, Math.round(doc.page_count * 0.35));
      doc.status = 'INDEXED';
      doc.chunk_count = estChunks;
      doc.image_count = estImages;
      doc.embedding_count = estChunks + estImages;
      doc.processing_time_ms = elapsed;
      doc.error_message = undefined;
      doc.updated_at = new Date().toISOString();

      // Add a sample chunk if none exists yet for this document
      if (!chunks.some((c) => c.document_id === doc.id)) {
        chunks = [
          {
            chunk_id: `chk-${doc.id}-p1-c1`,
            document_id: doc.id,
            document_title: doc.title,
            collection: 'agricultural_text',
            crop: doc.crop,
            document_type: doc.document_type,
            page_number: 1,
            section: '1.0 Abstract & Overview',
            source: doc.filename,
            text:
              doc.description ||
              `Extracted overview chunk from ${doc.title} (${getCropMeta(doc.crop).label}).`,
            token_count: 42,
            created_at: new Date().toISOString(),
          },
          ...chunks,
        ];
      }

      return {
        document_id: doc.id,
        document_title: doc.title,
        crop: doc.crop,
        status: 'INDEXED',
        current_stage: 'completed',
        progress_percent: 100,
        processing_time_ms: elapsed,
        chunk_size: settings.chunk_size,
        chunk_overlap: settings.chunk_overlap,
        text_embedding_model: settings.text_embedding_model,
        image_embedding_model: settings.image_embedding_model,
        updated_at: doc.updated_at,
        stages: buildStagesForState('completed', 'INDEXED'),
      };
    }

    const totalExpected = sim.stageDurationMs * (STAGE_ORDER.length - 1);
    const progress = Math.min(96, Math.max(12, Math.round((elapsed / totalExpected) * 100)));
    return {
      document_id: doc.id,
      document_title: doc.title,
      crop: doc.crop,
      status: 'PROCESSING',
      current_stage: currentStage,
      progress_percent: progress,
      processing_time_ms: elapsed,
      chunk_size: settings.chunk_size,
      chunk_overlap: settings.chunk_overlap,
      text_embedding_model: settings.text_embedding_model,
      image_embedding_model: settings.image_embedding_model,
      updated_at: new Date().toISOString(),
      stages: buildStagesForState(currentStage, 'PROCESSING'),
    };
  }

  if (doc.status === 'INDEXED') {
    return {
      document_id: doc.id,
      document_title: doc.title,
      crop: doc.crop,
      status: 'INDEXED',
      current_stage: 'completed',
      progress_percent: 100,
      processing_time_ms: doc.processing_time_ms ?? 35000,
      chunk_size: settings.chunk_size,
      chunk_overlap: settings.chunk_overlap,
      text_embedding_model: settings.text_embedding_model,
      image_embedding_model: settings.image_embedding_model,
      updated_at: doc.updated_at,
      stages: buildStagesForState('completed', 'INDEXED'),
    };
  }

  if (doc.status === 'FAILED') {
    return {
      document_id: doc.id,
      document_title: doc.title,
      crop: doc.crop,
      status: 'FAILED',
      current_stage: 'image_extraction',
      progress_percent: 42,
      processing_time_ms: doc.processing_time_ms ?? 9100,
      chunk_size: settings.chunk_size,
      chunk_overlap: settings.chunk_overlap,
      text_embedding_model: settings.text_embedding_model,
      image_embedding_model: settings.image_embedding_model,
      error_message: doc.error_message ?? undefined,
      updated_at: doc.updated_at,
      stages: buildStagesForState('image_extraction', 'FAILED', doc.error_message ?? undefined),
    };
  }

  return {
    document_id: doc.id,
    document_title: doc.title,
    crop: doc.crop,
    status: 'UPLOADED',
    current_stage: 'uploaded',
    progress_percent: 10,
    processing_time_ms: 0,
    chunk_size: settings.chunk_size,
    chunk_overlap: settings.chunk_overlap,
    text_embedding_model: settings.text_embedding_model,
    image_embedding_model: settings.image_embedding_model,
    updated_at: doc.updated_at,
    stages: buildStagesForState('uploaded', 'UPLOADED'),
  };
}

export const mockRagApi = {
  async uploadDocument(
    payload: DocumentUploadPayload,
    onProgress?: (percent: number) => void,
  ): Promise<DocumentMetadata> {
    for (const p of [20, 48, 76, 100]) {
      await delay(140);
      onProgress?.(p);
    }

    const id = `doc-${payload.crop}-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const localPreviewUrl = URL.createObjectURL(payload.file);
    const newDoc: DocumentMetadata = {
      id,
      title: payload.title.trim(),
      filename: payload.file.name,
      crop: payload.crop,
      document_type: payload.document_type,
      author: payload.author.trim() || 'Unknown Author',
      publication_year: payload.publication_year,
      source_organization: payload.source_organization.trim() || 'Linked Farm Knowledge Base',
      source_url: payload.source_url?.trim() || undefined,
      keywords: payload.keywords,
      description: payload.description.trim(),
      storage_path: buildExpectedStoragePath(payload.crop, payload.document_type, payload.file.name),
      file_size_bytes: payload.file.size,
      page_count: Math.max(8, Math.round(payload.file.size / 42000)),
      upload_date: now,
      updated_at: now,
      status: 'UPLOADED',
      chunk_count: 0,
      image_count: 0,
      embedding_count: 0,
      local_preview_url: localPreviewUrl,
    };

    documents = [newDoc, ...documents];
    return { ...newDoc };
  },

  async listDocuments(filters?: DocumentFilterParams): Promise<DocumentMetadata[]> {
    await delay(180);
    documents.forEach((doc) => syncSimulation(doc));

    let result = [...documents];
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      result = result.filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.filename.toLowerCase().includes(q) ||
          d.author.toLowerCase().includes(q) ||
          d.keywords.some((k) => k.toLowerCase().includes(q)),
      );
    }
    if (filters?.crop && filters.crop !== 'all') {
      result = result.filter((d) => d.crop === filters.crop);
    }
    if (filters?.document_type && filters.document_type !== 'all') {
      result = result.filter((d) => d.document_type === filters.document_type);
    }
    if (filters?.status && filters.status !== 'all') {
      result = result.filter((d) => d.status === filters.status);
    }

    const sortBy = filters?.sort_by ?? 'upload_date_desc';
    result.sort((a, b) => {
      if (sortBy === 'upload_date_asc') {
        return new Date(a.upload_date).getTime() - new Date(b.upload_date).getTime();
      }
      if (sortBy === 'title_asc') return a.title.localeCompare(b.title);
      if (sortBy === 'title_desc') return b.title.localeCompare(a.title);
      return new Date(b.upload_date).getTime() - new Date(a.upload_date).getTime();
    });

    return result.map((d) => ({ ...d }));
  },

  async getDocument(documentId: string): Promise<DocumentMetadata> {
    await delay(120);
    const doc = documents.find((d) => d.id === documentId);
    if (!doc) throw new Error(`Document "${documentId}" not found.`);
    syncSimulation(doc);
    return { ...doc };
  },

  async deleteDocument(documentId: string): Promise<{ deleted: boolean; document_id: string }> {
    await delay(220);
    const target = documents.find((d) => d.id === documentId);
    if (!target) throw new Error(`Document "${documentId}" not found.`);
    if (target.local_preview_url) {
      URL.revokeObjectURL(target.local_preview_url);
    }
    activeSimulations.delete(documentId);
    documents = documents.filter((d) => d.id !== documentId);
    chunks = chunks.filter((c) => c.document_id !== documentId);
    return { deleted: true, document_id: documentId };
  },

  async processDocument(
    documentId: string,
    _options?: { chunk_size?: number; chunk_overlap?: number },
  ): Promise<ProcessingStatusResponse> {
    await delay(180);
    const doc = documents.find((d) => d.id === documentId);
    if (!doc) throw new Error(`Document "${documentId}" not found.`);

    doc.status = 'PROCESSING';
    doc.error_message = undefined;
    doc.updated_at = new Date().toISOString();

    activeSimulations.set(doc.id, {
      startedAt: Date.now(),
      stageDurationMs: 1400,
      documentId: doc.id,
    });

    return syncSimulation(doc);
  },

  async getProcessingStatus(documentId: string): Promise<ProcessingStatusResponse> {
    await delay(100);
    const doc = documents.find((d) => d.id === documentId);
    if (!doc) throw new Error(`Document "${documentId}" not found.`);
    return syncSimulation(doc);
  },

  async getDashboardStatistics(): Promise<DashboardStatistics> {
    await delay(220);
    documents.forEach((doc) => syncSimulation(doc));

    const totalDocuments = documents.length;
    const totalChunks = documents.reduce((acc, d) => acc + d.chunk_count, 0);
    const totalImages = documents.reduce((acc, d) => acc + d.image_count, 0);
    const totalEmbeddings = documents.reduce((acc, d) => acc + d.embedding_count, 0);
    const totalIndexed = documents.filter((d) => d.status === 'INDEXED').length;
    const failedDocuments = documents.filter((d) => d.status === 'FAILED').length;
    const processingDocuments = documents.filter((d) => d.status === 'PROCESSING').length;
    const uploadedDocuments = documents.filter((d) => d.status === 'UPLOADED').length;

    const documentsByCrop = CROP_CATEGORIES.map((crop) => {
      const items = documents.filter((d) => d.crop === crop.value);
      return {
        crop: crop.value,
        label: crop.label,
        count: items.length,
        indexed: items.filter((d) => d.status === 'INDEXED').length,
      };
    });

    const documentsByType = DOCUMENT_TYPES.map((type) => ({
      type: type.value,
      label: type.label,
      count: documents.filter((d) => d.document_type === type.value).length,
    })).filter((entry) => entry.count > 0);

    const recentDocuments = [...documents]
      .sort((a, b) => new Date(b.upload_date).getTime() - new Date(a.upload_date).getTime())
      .slice(0, 5)
      .map((d) => ({ ...d }));

    return {
      total_documents: totalDocuments,
      total_chunks: totalChunks,
      total_images: totalImages,
      total_indexed_documents: totalIndexed,
      failed_documents: failedDocuments,
      total_embeddings: totalEmbeddings,
      documents_by_crop: documentsByCrop,
      documents_by_type: documentsByType,
      processing_activity: [
        { date: 'Dec 10', uploaded: 1, indexed: 1, failed: 0 },
        { date: 'Dec 12', uploaded: 1, indexed: 1, failed: 0 },
        { date: 'Dec 14', uploaded: 1, indexed: 1, failed: 0 },
        { date: 'Dec 16', uploaded: 1, indexed: 1, failed: 0 },
        { date: 'Dec 18', uploaded: 1, indexed: 1, failed: 0 },
        { date: 'Dec 20', uploaded: 1, indexed: 0, failed: 0 },
        { date: 'Dec 22', uploaded: 1, indexed: 0, failed: 1 },
      ],
      indexing_status: [
        { status: 'INDEXED', label: 'Indexed', count: totalIndexed },
        { status: 'PROCESSING', label: 'Processing', count: processingDocuments },
        { status: 'UPLOADED', label: 'Uploaded', count: uploadedDocuments },
        { status: 'FAILED', label: 'Failed', count: failedDocuments },
      ],
      recent_documents: recentDocuments,
    };
  },

  async getVectorStoreStatistics(): Promise<VectorStoreStatistics> {
    await delay(200);
    documents.forEach((doc) => syncSimulation(doc));
    const settings = loadSettings();

    const totalTextVectors = documents.reduce((sum, d) => sum + d.chunk_count, 0);
    const totalImageVectors = documents.reduce((sum, d) => sum + d.image_count, 0);
    const indexedDocs = documents.filter((d) => d.status === 'INDEXED');
    const sortedUpdated = indexedDocs.map((d) => d.updated_at).sort();
    const latestIndexed = sortedUpdated[sortedUpdated.length - 1] ?? new Date().toISOString();

    return {
      total_text_vectors: totalTextVectors,
      total_image_vectors: totalImageVectors,
      indexed_document_count: indexedDocs.length,
      last_indexing_time: latestIndexed,
      chunk_config: {
        chunk_size: settings.chunk_size,
        chunk_overlap: settings.chunk_overlap,
      },
      collections: [
        {
          name: 'agricultural_text',
          modality: 'text',
          total_vectors: totalTextVectors,
          embedding_model: settings.text_embedding_model,
          vector_dimensions: 1024,
          distance_metric: 'cosine',
          last_indexed_at: latestIndexed,
        },
        {
          name: 'agricultural_images',
          modality: 'image',
          total_vectors: totalImageVectors,
          embedding_model: settings.image_embedding_model,
          vector_dimensions: 768,
          distance_metric: 'cosine',
          last_indexed_at: latestIndexed,
        },
      ],
      sample_chunks: chunks.map((c) => ({ ...c })),
    };
  },

  async queryRag(request: RagQueryRequest): Promise<RagQueryResponse> {
    await delay(650);
    const cropFilter = request.crop ?? 'all';
    const queryLower = request.question.toLowerCase();

    const matchingChunks = chunks
      .filter((c) => c.collection === 'agricultural_text')
      .filter((c) => cropFilter === 'all' || c.crop === cropFilter)
      .map((c, idx) => {
        const keywordHits = queryLower
          .split(/\s+/)
          .filter((w) => w.length > 3)
          .filter((w) => c.text.toLowerCase().includes(w) || c.document_title.toLowerCase().includes(w)).length;
        const score = Math.min(0.96, 0.71 + keywordHits * 0.055 - idx * 0.02);
        return {
          chunk_id: c.chunk_id,
          document_id: c.document_id,
          document_title: c.document_title,
          crop: c.crop,
          document_type: c.document_type,
          page_number: c.page_number,
          section: c.section,
          score: Number(score.toFixed(2)),
          content: c.text,
          source_url: documents.find((d) => d.id === c.document_id)?.source_url ?? undefined,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, request.top_k ?? 4);

    const matchingImages =
      request.include_images === false
        ? []
        : MOCK_RAG_IMAGES.filter((img) => cropFilter === 'all' || img.crop === cropFilter).slice(0, 2);

    const isLateBlight = queryLower.includes('late blight') || queryLower.includes('tomato');
    const answer = isLateBlight
      ? `Based on the indexed Linked Farm mock corpus, **late blight** (*Phytophthora infestans*) on tomato presents as water-soaked, pale green to dark brown irregular lesions on leaflet tips and margins, often accompanied by white downy sporulation on the underside during cool, humid conditions (15–22°C, >90% RH).\n\n**Recommended Management Practices:**\n1. **Cultural Prevention:** Use resistant cultivars, certified disease-free transplants, wider spacing for canopy airflow, and drip irrigation instead of overhead watering.\n2. **Sanitation:** Remove and destroy volunteer tomato/potato hosts and infected crop debris outside the field border.\n3. **Fungicide Rotation:** When weather alerts favor infection, alternate registered protectant and targeted systemic fungicides from different FRAC mode-of-action groups. Verify approved local active ingredients, rates, and pre-harvest intervals with a qualified agronomist.`
      : `Mock RAG synthesis for "${request.question}"${
          cropFilter !== 'all' ? ` (Crop: ${getCropMeta(cropFilter).label})` : ''
        }:\n\nThe top retrieved chunks highlight integrated scouting, sanitation, resistant varieties, and targeted interventions from the Linked Farm corpus. Connect the live FastAPI backend (\`/api/v1/rag/query\`) to run real BAAI/bge-m3 vector search and LLM synthesis against ChromaDB.`;

    return {
      query_id: `q-${Date.now().toString(36)}`,
      mode: matchingImages.length > 0 ? 'multimodal' : 'text',
      question: request.question,
      crop_filter: cropFilter,
      generated_answer: answer,
      confidence: matchingChunks.length > 0 ? Math.min(0.92, matchingChunks[0].score) : 0.45,
      latency_ms: 642,
      retrieved_chunks: matchingChunks,
      retrieved_images: matchingImages,
      disclaimer:
        'Mock response generated locally for UI verification. Always validate pesticide rates with local extension guidelines and connect FastAPI for real RAG answers.',
      is_mock: true,
    };
  },

  async queryRagWithImage(
    file: File,
    options?: { question?: string; crop?: CropCategory | 'all'; top_k?: number },
  ): Promise<RagQueryResponse> {
    await delay(800);
    const cropFilter = options?.crop ?? 'all';
    const inferredCrop: CropCategory =
      cropFilter !== 'all'
        ? cropFilter
        : file.name.toLowerCase().includes('maiz')
          ? 'maize'
          : file.name.toLowerCase().includes('potato')
            ? 'potato'
            : file.name.toLowerCase().includes('pepper')
              ? 'pepper'
              : file.name.toLowerCase().includes('apple')
                ? 'apple'
                : 'tomato';

    const matchedImages = MOCK_RAG_IMAGES.filter((img) => img.crop === inferredCrop).slice(0, 2);
    const matchedChunks = chunks
      .filter((c) => c.collection === 'agricultural_text' && c.crop === inferredCrop)
      .slice(0, options?.top_k ?? 3)
      .map((c, idx) => ({
        chunk_id: c.chunk_id,
        document_id: c.document_id,
        document_title: c.document_title,
        crop: c.crop,
        document_type: c.document_type,
        page_number: c.page_number,
        section: c.section,
        score: Number((0.88 - idx * 0.04).toFixed(2)),
        content: c.text,
      }));

    const typeHint = matchedChunks[0]
      ? getDocumentTypeMeta(matchedChunks[0].document_type).label
      : 'Disease Management';

    return {
      query_id: `qi-${Date.now().toString(36)}`,
      mode: 'image',
      question:
        options?.question?.trim() ||
        `Image similarity search for uploaded sample: ${file.name}`,
      crop_filter: cropFilter,
      generated_answer: `Mock CLIP/SigLIP image retrieval matched your uploaded sample (**${file.name}**) against the **${getCropMeta(inferredCrop).label}** visual reference set in \`agricultural_images\`.\n\nRelated ${typeHint} chunks were retrieved from the indexed corpus to summarize visual diagnostic indicators and preventive actions. Connect the live FastAPI endpoint (\`/api/v1/rag/query-image\`) for real vision-embedding similarity search.`,
      confidence: 0.84,
      latency_ms: 785,
      retrieved_chunks: matchedChunks,
      retrieved_images: matchedImages,
      disclaimer:
        'Mock image-retrieval response for frontend testing. Real CLIP/SigLIP embeddings run on the FastAPI backend.',
      is_mock: true,
    };
  },
};
