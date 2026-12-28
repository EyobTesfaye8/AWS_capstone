import { z } from 'zod';
import { servicesConfig } from '../config/services';
import { ServiceUnavailableError } from '../utils/errors.util';
import { fetchJsonValidated } from '../utils/http-client.util';
import { logger } from '../utils/logger.util';

export interface RagPassage {
  chunk_id: string;
  text: string;
  source_title: string;
  source_url: string;
  relevance_score: number;
}

const ragPassageSchema = z.object({
  chunk_id: z.string(),
  text: z.string(),
  source_title: z.string(),
  source_url: z.string(),
  relevance_score: z.number().finite().min(0).max(1),
});

export function normalizeRagPassages(raw: unknown): RagPassage[] {
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as Record<string, unknown>;
  const candidates = Array.isArray(record.passages)
    ? record.passages
    : Array.isArray(record.results)
      ? record.results
      : [];

  const passages: RagPassage[] = [];
  for (const item of candidates) {
    const parsed = ragPassageSchema.safeParse(item);
    if (parsed.success) {
      passages.push(parsed.data);
    }
  }
  return passages;
}

export async function tryRetrievePassagesForAgent(
  params: ProtocolSearchParams,
  requestId?: string,
): Promise<RagPassage[]> {
  if (!servicesConfig.rag.isConfigured) {
    return [];
  }
  try {
    const raw = await searchProtocols(params, requestId);
    return normalizeRagPassages(raw);
  } catch (err) {
    logger.warn({ err, requestId }, 'RAG lookup failed; passing empty passages to agent');
    return [];
  }
}

export interface ProtocolSearchParams {
  q?: string;
  crop?: string;
  condition?: string;
  growth_stage?: string;
  top_k?: number;
}

export interface KnowledgeDocumentMetadata {
  source_title?: string;
  source_url?: string;
  crop?: string;
  condition?: string;
  growth_stage?: string;
}

function assertRagConfigured(): void {
  if (!servicesConfig.rag.isConfigured) {
    throw new ServiceUnavailableError('RAG service is not configured', 'UPSTREAM_NOT_CONFIGURED');
  }
}

function appendMetadata(formData: FormData, metadata: KnowledgeDocumentMetadata): void {
  const entries: Array<[keyof KnowledgeDocumentMetadata, string | undefined]> = [
    ['source_title', metadata.source_title],
    ['source_url', metadata.source_url],
    ['crop', metadata.crop],
    ['condition', metadata.condition],
    ['growth_stage', metadata.growth_stage],
  ];

  for (const [key, value] of entries) {
    if (value !== undefined) {
      formData.append(key, value);
    }
  }
}

export async function searchProtocols(
  params: ProtocolSearchParams,
  requestId?: string,
): Promise<unknown> {
  assertRagConfigured();

  const url = new URL(`${servicesConfig.rag.baseUrl}/protocols`);
  if (params.q !== undefined) url.searchParams.set('q', params.q);
  if (params.crop !== undefined) url.searchParams.set('crop', params.crop);
  if (params.condition !== undefined) url.searchParams.set('condition', params.condition);
  if (params.growth_stage !== undefined) url.searchParams.set('growth_stage', params.growth_stage);
  if (params.top_k !== undefined) url.searchParams.set('top_k', String(params.top_k));

  return fetchJsonValidated(url.toString(), z.unknown(), {
    method: 'GET',
    timeoutMs: servicesConfig.rag.timeoutMs,
    serviceName: servicesConfig.rag.name,
    requestId,
  });
}

export async function ingestDocument(
  params: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    metadata: KnowledgeDocumentMetadata & { source_title: string };
  },
  requestId?: string,
): Promise<unknown> {
  assertRagConfigured();

  const formData = new FormData();
  formData.append(
    'file',
    new Blob([new Uint8Array(params.buffer)], { type: params.mimeType }),
    params.filename,
  );
  appendMetadata(formData, params.metadata);

  return fetchJsonValidated(`${servicesConfig.rag.baseUrl}/ingest`, z.unknown(), {
    method: 'POST',
    body: formData,
    timeoutMs: servicesConfig.rag.ingestTimeoutMs,
    serviceName: servicesConfig.rag.name,
    requestId,
  });
}

export async function updateDocument(
  documentId: string,
  params: {
    buffer?: Buffer;
    filename?: string;
    mimeType?: string;
    metadata: KnowledgeDocumentMetadata;
  },
  requestId?: string,
): Promise<unknown> {
  assertRagConfigured();

  const url = `${servicesConfig.rag.baseUrl}/documents/${encodeURIComponent(documentId)}`;

  if (params.buffer) {
    const formData = new FormData();
    formData.append(
      'file',
      new Blob([new Uint8Array(params.buffer)], {
        type: params.mimeType ?? 'application/octet-stream',
      }),
      params.filename ?? 'document',
    );
    appendMetadata(formData, params.metadata);

    return fetchJsonValidated(url, z.unknown(), {
      method: 'PUT',
      body: formData,
      timeoutMs: servicesConfig.rag.ingestTimeoutMs,
      serviceName: servicesConfig.rag.name,
      requestId,
    });
  }

  return fetchJsonValidated(url, z.unknown(), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params.metadata),
    timeoutMs: servicesConfig.rag.ingestTimeoutMs,
    serviceName: servicesConfig.rag.name,
    requestId,
  });
}
