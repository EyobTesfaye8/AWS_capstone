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

export interface RagQueryResult {
  generated_answer: string;
  evidence_sufficient: boolean;
  confidence: number | null;
  citations: Array<{ source_title: string; source_url: string }>;
  support_status: string | null;
}

const KNOWN_CROP_PREFIXES = new Set([
  'apple',
  'bean',
  'coffee',
  'corn',
  'maize',
  'pepper',
  'potato',
  'tomato',
  'wheat',
]);

export function normalizeCropForRag(crop?: string | null): string | undefined {
  if (!crop) return undefined;
  const cleaned = crop.trim().toLowerCase();
  if (!cleaned) return undefined;
  return cleaned === 'corn' ? 'maize' : cleaned;
}

export function normalizeConditionLabel(label?: string | null): string | undefined {
  if (!label) return undefined;
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  // Convert CV taxonomy labels like "Corn_Common_Rust" -> "common rust"
  if (trimmed.includes('_')) {
    const parts = trimmed.split('_').filter(Boolean);
    if (parts.length >= 2 && KNOWN_CROP_PREFIXES.has(parts[0].toLowerCase())) {
      return parts.slice(1).join(' ').toLowerCase();
    }
    return parts.join(' ').toLowerCase();
  }
  return trimmed;
}

const ragPassageSchema = z.object({
  chunk_id: z.string(),
  text: z.string(),
  source_title: z.string(),
  source_url: z.string(),
  relevance_score: z.number().finite().min(0).max(1),
});

// Member 2's live FarmPrint GET /protocols response shape
const liveRagResultSchema = z.object({
  document_id: z.string().optional(),
  chunk_id: z.string().optional(),
  page_number: z.number().int().nullable().optional(),
  passage: z.string(),
  source_title: z.string().nullable().optional(),
  source_url: z.string().nullable().optional(),
  score: z.number().finite(),
});

const ragQueryResponseSchema = z.object({
  generated_answer: z.string(),
  evidence_sufficient: z.boolean().optional().default(true),
  confidence: z.number().finite().nullable().optional(),
  support_status: z.string().nullable().optional(),
  citations: z.array(z.string()).optional().default([]),
  retrieved_chunks: z
    .array(
      z.object({
        document_title: z.string().nullable().optional(),
        source_url: z.string().nullable().optional(),
        page_number: z.number().int().nullable().optional(),
      }),
    )
    .optional()
    .default([]),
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
  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    const canonical = ragPassageSchema.safeParse(item);
    if (canonical.success) {
      passages.push(canonical.data);
      continue;
    }

    const live = liveRagResultSchema.safeParse(item);
    if (live.success) {
      const clampedScore = Math.max(0, Math.min(1, live.data.score));
      const docId = live.data.document_id ?? `doc_${i + 1}`;
      const pageSuffix =
        typeof live.data.page_number === 'number' ? `_p${live.data.page_number}` : '';
      passages.push({
        chunk_id: live.data.chunk_id ?? `${docId}${pageSuffix}_${i + 1}`,
        text: live.data.passage,
        source_title: live.data.source_title?.trim() || docId,
        source_url: live.data.source_url?.trim() || '',
        relevance_score: clampedScore,
      });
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
    const normalizedCrop = normalizeCropForRag(params.crop);
    const normalizedCondition = normalizeConditionLabel(params.condition);
    const cleanedQuery = params.q
      ?.replace(/\b([A-Za-z]+_[A-Za-z0-9_]+)\b/g, (token) => normalizeConditionLabel(token) ?? token)
      .trim();

    const raw = await searchProtocols(
      {
        ...params,
        q: cleanedQuery,
        crop: normalizedCrop,
        condition: normalizedCondition,
      },
      requestId,
    );
    return normalizeRagPassages(raw);
  } catch (err) {
    logger.warn({ err, requestId }, 'RAG lookup failed; passing empty passages to agent');
    return [];
  }
}

// Member 2's live FarmPrint RAG maps any bare "rust" phrase to maize "common rust".
// Disambiguate non-maize rust queries with scientific names before calling /api/v1/rag/query.
export function disambiguateNonMaizeRust(
  text: string,
  crop?: string | null,
): string {
  const norm = crop?.trim().toLowerCase();
  if (!norm || norm === 'maize' || norm === 'corn') return text;
  if (norm === 'coffee') {
    return text.replace(/\b(?:coffee\s+)?leaf\s+rust\b|\brust\b/gi, 'Hemileia vastatrix (CLR)');
  }
  if (norm === 'wheat') {
    return text.replace(/\b(?:wheat\s+)?(?:stripe|yellow)\s+rust\b/gi, 'Puccinia striiformis (YR)');
  }
  if (norm === 'bean') {
    return text.replace(/\b(?:common\s+)?bean\s+rust\b|\brust\b/gi, 'Uromyces appendiculatus');
  }
  if (norm === 'apple') {
    return text.replace(/\bcedar[\s-]+apple\s+rust\b/gi, 'Gymnosporangium juniperi-virginianae');
  }
  return text;
}

export async function queryRagLlm(
  params: {
    question: string;
    crop?: string | null;
    disease?: string | null;
    top_k?: number;
    prioritize_ethiopian?: boolean;
  },
  requestId?: string,
): Promise<RagQueryResult> {
  assertRagConfigured();

  const normalizedCrop = normalizeCropForRag(params.crop);
  const rawDisease = normalizeConditionLabel(params.disease);
  const safeQuestion = disambiguateNonMaizeRust(params.question.trim(), normalizedCrop);
  const safeDisease = rawDisease
    ? disambiguateNonMaizeRust(rawDisease, normalizedCrop)
    : undefined;
  const body = {
    question: safeQuestion.slice(0, 1480),
    crop: normalizedCrop ?? null,
    disease: safeDisease ?? null,
    top_k: params.top_k ?? 5,
    include_images: false,
    prioritize_ethiopian: params.prioritize_ethiopian ?? true,
  };

  const data = await fetchJsonValidated(
    `${servicesConfig.rag.baseUrl}/api/v1/rag/query`,
    ragQueryResponseSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: Math.max(servicesConfig.rag.timeoutMs, 30000),
      serviceName: servicesConfig.rag.name,
      requestId,
    },
  );

  const citationsList = data.citations ?? [];
  const chunksList = data.retrieved_chunks ?? [];
  const seenCitations = new Set<string>();
  const citations: Array<{ source_title: string; source_url: string }> = [];

  for (let idx = 0; idx < citationsList.length; idx += 1) {
    const rawEntry = citationsList[idx]?.trim();
    if (!rawEntry) continue;
    // Strip trailing chunk/page suffixes (e.g. " — Section, p. 2") when deduplicating titles
    const shortTitle = rawEntry.replace(/\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$/i, '').trim();
    const displayTitle = shortTitle || rawEntry;
    const dedupeKey = displayTitle.toLowerCase();
    if (seenCitations.has(dedupeKey)) continue;
    seenCitations.add(dedupeKey);
    citations.push({
      source_title: displayTitle,
      source_url: chunksList[idx]?.source_url?.trim() || '',
    });
  }

  return {
    generated_answer: data.generated_answer.trim(),
    evidence_sufficient: data.evidence_sufficient ?? true,
    confidence: data.confidence ?? null,
    citations,
    support_status: data.support_status ?? null,
  };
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

const srsPassageSchema = z.object({
  chunk_id: z.string().min(1),
  text: z.string().min(1),
  source_title: z.string().min(1),
  source_url: z.string().nullable().optional(),
  relevance_score: z.number().finite(),
});

// Live FarmPlant RAG /protocols compat response schema
const compatProtocolResultSchema = z.object({
  document_id: z.string().min(1),
  source_title: z.string().nullable().optional(),
  source_url: z.string().nullable().optional(),
  page_number: z.number().int().nullable().optional(),
  score: z.number().finite(),
  passage: z.string().min(1),
});

function clampUnitScore(score: number): number {
  return Math.max(0, Math.min(1, Number(score.toFixed(4))));
}

export function normalizeRagPassages(raw: unknown): RagPassage[] {
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as Record<string, unknown>;
  const candidates = Array.isArray(record.passages)
    ? record.passages
    : Array.isArray(record.results)
      ? record.results
      : [];

  const passages: RagPassage[] = [];
  for (let idx = 0; idx < candidates.length; idx += 1) {
    const item = candidates[idx];

    const srsParsed = srsPassageSchema.safeParse(item);
    if (srsParsed.success) {
      passages.push({
        chunk_id: srsParsed.data.chunk_id,
        text: srsParsed.data.text,
        source_title: srsParsed.data.source_title,
        source_url: srsParsed.data.source_url ?? '',
        relevance_score: clampUnitScore(srsParsed.data.relevance_score),
      });
      continue;
    }

    const compatParsed = compatProtocolResultSchema.safeParse(item);
    if (compatParsed.success) {
      const pageSuffix =
        compatParsed.data.page_number !== null && compatParsed.data.page_number !== undefined
          ? `_p${compatParsed.data.page_number}`
          : '';
      passages.push({
        chunk_id: `${compatParsed.data.document_id}${pageSuffix}_${idx}`,
        text: compatParsed.data.passage,
        source_title: compatParsed.data.source_title?.trim() || compatParsed.data.document_id,
        source_url: compatParsed.data.source_url ?? '',
        relevance_score: clampUnitScore(compatParsed.data.score),
      });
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

function assertRagConfigured(): void {
  if (!servicesConfig.rag.isConfigured) {
    throw new ServiceUnavailableError('RAG service is not configured', 'UPSTREAM_NOT_CONFIGURED');
  }
}

function getRagAdminHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (servicesConfig.rag.apiKey) {
    headers['X-API-Key'] = servicesConfig.rag.apiKey;
  }
  return headers;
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
    headers: getRagAdminHeaders(),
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
      headers: getRagAdminHeaders(),
      body: formData,
      timeoutMs: servicesConfig.rag.ingestTimeoutMs,
      serviceName: servicesConfig.rag.name,
      requestId,
    });
  }

  return fetchJsonValidated(url, z.unknown(), {
    method: 'PUT',
    headers: getRagAdminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params.metadata),
    timeoutMs: servicesConfig.rag.ingestTimeoutMs,
    serviceName: servicesConfig.rag.name,
    requestId,
  });
}
