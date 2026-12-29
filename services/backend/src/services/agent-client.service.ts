import { z } from 'zod';
import { servicesConfig } from '../config/services';
import type {
  AgentChatResponse,
  AgentDiagnosisResponse,
  Citation,
  CvServiceResponse,
} from '../types/scan.types';
import type { WeatherSnapshot } from '../types/weather.types';
import { ServiceUnavailableError } from '../utils/errors.util';
import { fetchJsonValidated } from '../utils/http-client.util';
import { logger } from '../utils/logger.util';
import {
  normalizeConditionLabel,
  normalizeCropForRag,
  queryRagLlm,
  type RagPassage,
} from './rag-client.service';

export interface AgentScanContext {
  farm_region: string;
  crop_type: string;
  planting_stage: string | null;
  farmer_notes: string | null;
}

interface AgentWeatherContext {
  temperature_c: number | null;
  humidity_percent: number | null;
  rainfall_probability: number | null;
  source: string | null;
  observed_at: string | null;
}

interface AgentAssessRequest {
  scan_id: string;
  farm_id: string;
  crop: string;
  growth_stage: string | null;
  cv_result: {
    quality_passed: boolean;
    quality_issue: string | null;
    crop: string;
    predictions: Array<{
      label: string;
      category: string;
      confidence: number;
      bbox: number[];
    }>;
  };
  rag_result: {
    passages: RagPassage[];
  };
  weather: AgentWeatherContext;
  user_question: string | null;
}

const agentOutputSchema = z.object({
  scan_id: z.string(),
  status: z.string(),
  diagnosis: z.string().nullable().optional(),
  confidence: z.number().finite().min(0).max(1).nullable().optional(),
  explanation: z.string(),
  recommendations: z.array(z.string()).optional(),
  sources: z.array(z.string()).optional(),
  warning: z.string().nullable().optional(),
  needs_expert_review: z.boolean().optional(),
});

function assertAgentConfigured(): void {
  if (!servicesConfig.agent.isConfigured) {
    throw new ServiceUnavailableError('Agent service is not configured', 'UPSTREAM_NOT_CONFIGURED');
  }
}

function toAgentWeather(weather: WeatherSnapshot): AgentWeatherContext {
  if (weather.status === 'ok') {
    return {
      temperature_c: weather.temperature_c,
      humidity_percent: weather.relative_humidity_pct,
      rainfall_probability: weather.precipitation_probability_pct,
      source: weather.provider,
      observed_at: weather.fetched_at,
    };
  }
  return {
    temperature_c: null,
    humidity_percent: null,
    rainfall_probability: null,
    source: weather.provider,
    observed_at: weather.fetched_at,
  };
}

export function parseAgentSources(sources: string[], ragPassages: RagPassage[] = []): Citation[] {
  const seen = new Set<string>();
  const parsed: Citation[] = [];

  for (const rawEntry of sources) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    let item: Citation;
    // Live agent formats citations as "<source_title> - <source_url>" (sometimes empty URL -> trailing " -")
    const sepIdx = entry.lastIndexOf(' - http');
    if (sepIdx > 0) {
      item = {
        source_title: entry.slice(0, sepIdx).trim(),
        source_url: entry.slice(sepIdx + 3).trim(),
      };
    } else if (/^https?:\/\//i.test(entry)) {
      const matched = ragPassages.find((p) => p.source_url === entry);
      item = {
        source_title: matched?.source_title ?? entry,
        source_url: entry,
      };
    } else {
      const cleanedTitle = entry.replace(/\s*-\s*$/, '').trim();
      if (!cleanedTitle) continue;
      const matched = ragPassages.find(
        (p) =>
          p.source_title.toLowerCase() === cleanedTitle.toLowerCase() ||
          p.chunk_id === cleanedTitle,
      );
      item = matched
        ? {
            source_title: matched.source_title,
            source_url: matched.source_url,
          }
        : {
            source_title: cleanedTitle,
            source_url: '',
          };
    }

    const dedupeKey = `${item.source_title.toLowerCase()}|${item.source_url.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    parsed.push(item);
  }

  return parsed;
}

async function callAgentAssess(
  body: AgentAssessRequest,
  requestId?: string,
): Promise<z.infer<typeof agentOutputSchema>> {
  assertAgentConfigured();

  return fetchJsonValidated(
    `${servicesConfig.agent.baseUrl}/agent/assess`,
    agentOutputSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: servicesConfig.agent.timeoutMs,
      serviceName: servicesConfig.agent.name,
      requestId,
    },
  );
}

export async function generateDiagnosis(
  payload: {
    scan_id: string;
    farm_id: string;
    scan_context: AgentScanContext;
    cv_result: CvServiceResponse;
    rag_result?: { passages: RagPassage[] };
    weather: WeatherSnapshot;
    confidence_threshold: number;
  },
  requestId?: string,
): Promise<AgentDiagnosisResponse> {
  const rawCrop = payload.cv_result.crop ?? payload.scan_context.crop_type;
  const crop = normalizeCropForRag(rawCrop) ?? rawCrop;
  const passages = payload.rag_result?.passages ?? [];

  const raw = await callAgentAssess(
    {
      scan_id: payload.scan_id,
      farm_id: payload.farm_id,
      crop,
      growth_stage: payload.scan_context.planting_stage,
      cv_result: {
        quality_passed: payload.cv_result.quality_passed,
        quality_issue: payload.cv_result.quality_issue,
        crop,
        predictions: payload.cv_result.predictions.map((prediction) => ({
          label: normalizeConditionLabel(prediction.label) ?? prediction.label,
          category: prediction.category,
          confidence: prediction.confidence,
          bbox: prediction.bbox.map((coord) => Math.round(coord)),
        })),
      },
      rag_result: { passages },
      weather: toAgentWeather(payload.weather),
      user_question: null,
    },
    requestId,
  );

  const needsEscalation =
    raw.needs_expert_review === true || raw.status.trim().toLowerCase() === 'review';

  return {
    diagnosis_summary: raw.explanation,
    needs_expert_escalation: needsEscalation,
    treatment_steps: raw.recommendations ?? [],
    // Live agent v1.0.0 does not return separate dosage or preventive fields yet.
    dosage_and_timing: null,
    preventive_measures: [],
    uncertainty_notice: raw.warning ?? null,
    citations: parseAgentSources(raw.sources ?? [], passages),
  };
}

export function buildRagFollowUpQuery(
  crop: string,
  condition: string,
  userMessage: string,
): string {
  const cleaned = userMessage.trim().replace(/\s+/g, ' ');
  const lower = cleaned.toLowerCase();
  const normCrop = crop.trim();
  const normCondition = condition.trim();

  const parts: string[] = [];
  if (normCrop && !lower.includes(normCrop.toLowerCase())) {
    parts.push(normCrop);
  }
  if (
    normCondition &&
    normCondition.toLowerCase() !== 'unknown condition' &&
    !lower.includes(normCondition.toLowerCase())
  ) {
    parts.push(normCondition);
  }

  const prefix = parts.length > 0 ? `${parts.join(' ')}: ` : '';
  const isVagueAction =
    /\b(next steps?|what (should|can|do) i do|what now|how (do|can) i (treat|fix|manage|handle|control|stop)|treatment|remedy|cure|help|advice|recommend)\b/i.test(
      cleaned,
    );
  const hasDomainTerms = /\b(management|prevention|treatment|control|symptoms|fungicide)\b/i.test(
    cleaned,
  );
  const suffix =
    isVagueAction && !hasDomainTerms ? ' (management, prevention, treatment)' : '';

  return `${prefix}${cleaned}${suffix}`.trim();
}

export async function sendFollowUpChat(
  payload: {
    scan_id: string;
    farm_id: string;
    scan_context: AgentScanContext;
    cv_result: {
      label: string;
      category: string;
      confidence: number;
      crop: string | null;
      bounding_boxes: Array<{
        label: string;
        category: string;
        confidence: number;
        bbox: [number, number, number, number];
      }>;
    };
    rag_result?: { passages: RagPassage[] };
    weather: WeatherSnapshot;
    treatment_plan: unknown;
    citations: unknown[];
    history: Array<{ sender: 'user' | 'assistant'; message_text: string }>;
    message: string;
  },
  requestId?: string,
): Promise<AgentChatResponse> {
  const rawCrop = payload.cv_result.crop ?? payload.scan_context.crop_type;
  const crop = normalizeCropForRag(rawCrop) ?? rawCrop;
  const condition = normalizeConditionLabel(payload.cv_result.label) ?? payload.cv_result.label;
  const passages = payload.rag_result?.passages ?? [];

  // Respond warmly to simple greetings without forcing a rigid disease-report template
  const normalizedMsg = payload.message.trim().toLowerCase().replace(/[!.,?]+$/g, '');
  const GREETINGS = new Set([
    'hi',
    'hello',
    'hey',
    'selam',
    'good morning',
    'good afternoon',
    'good evening',
    'hi there',
    'hello there',
    'thanks',
    'thank you',
  ]);
  if (GREETINGS.has(normalizedMsg)) {
    const isThanks = normalizedMsg.startsWith('thank');
    return {
      reply: isThanks
        ? `You're welcome! Let me know if you have any other questions about **${condition}** on your **${crop}** crop.`
        : `Hello! I'm ready to help with your **${crop}** scan (**${condition}**, ${Math.round(payload.cv_result.confidence * 100)}% model confidence). What would you like to know — symptoms, prevention, resistant varieties, or safe management?`,
      citations: [],
      refused: false,
      refusal_reason: null,
    };
  }

  // Fold recent saved chat turns only for the /agent/assess fallback path.
  const recentHistory = payload.history.slice(-6);
  const formattedQuestion =
    recentHistory.length > 0
      ? [
          'Previous conversation for this scan:',
          ...recentHistory.map(
            (m) => `${m.sender === 'user' ? 'Farmer' : 'Advisor'}: ${m.message_text.slice(0, 260)}`,
          ),
          '',
          `Follow-up question from farmer: ${payload.message}`,
        ].join('\n')
      : payload.message;

  // Prefer the live RAG LLM endpoint (/api/v1/rag/query) for interactive Q&A.
  // Keep the retrieval query concise and anchored on crop + disease — verbose
  // boilerplate or chat history degrades FarmPrint's cross-encoder reranker score.
  if (servicesConfig.rag.isConfigured) {
    try {
      const ragQuery = buildRagFollowUpQuery(crop, condition, payload.message);
      let ragAnswer = await queryRagLlm(
        {
          question: ragQuery,
          crop,
          disease: condition,
          top_k: 5,
          prioritize_ethiopian: true,
        },
        requestId,
      );

      // If a conversational phrasing still trips the RAG evidence gate, retry once
      // with a clean disease-scoped advisory query before returning Insufficient Evidence.
      const isShortOrContextual =
        payload.message.trim().split(/\s+/).length <= 10 ||
        /\b(it|this|that|next|step|now|do|treat|fix|help|spray|cure)\b/i.test(payload.message);
      if (
        !ragAnswer.evidence_sufficient &&
        (isShortOrContextual || passages.some((p) => p.relevance_score >= 0.4)) &&
        condition.toLowerCase() !== 'unknown condition'
      ) {
        logger.info(
          { requestId, ragQuery, crop, condition },
          'Initial RAG follow-up below threshold; retrying with canonical crop+disease query',
        );
        const retryAnswer = await queryRagLlm(
          {
            question: `Provide concise symptoms, prevention, and safe management advice for ${condition} on ${crop} in Ethiopia.`,
            crop,
            disease: condition,
            top_k: 5,
            prioritize_ethiopian: true,
          },
          requestId,
        );
        if (retryAnswer.evidence_sufficient && retryAnswer.generated_answer) {
          ragAnswer = retryAnswer;
        }
      }

      if (ragAnswer.generated_answer) {
        return {
          reply: ragAnswer.generated_answer,
          citations: ragAnswer.citations,
          refused: false,
          refusal_reason: null,
        };
      }
    } catch (err) {
      logger.warn({ err, requestId }, 'RAG LLM follow-up failed; falling back to agent /agent/assess');
    }
  }

  const predictions =
    payload.cv_result.bounding_boxes.length > 0
      ? payload.cv_result.bounding_boxes.map((prediction) => ({
          label: normalizeConditionLabel(prediction.label) ?? prediction.label,
          category: prediction.category,
          confidence: prediction.confidence,
          bbox: prediction.bbox.map((coord) => Math.round(coord)),
        }))
      : [
          {
            label: condition,
            category: payload.cv_result.category,
            confidence: payload.cv_result.confidence,
            bbox: [0, 0, 0, 0],
          },
        ];

  const raw = await callAgentAssess(
    {
      scan_id: payload.scan_id,
      farm_id: payload.farm_id,
      crop,
      growth_stage: payload.scan_context.planting_stage,
      cv_result: {
        quality_passed: true,
        quality_issue: null,
        crop,
        predictions,
      },
      rag_result: { passages },
      weather: toAgentWeather(payload.weather),
      user_question: formattedQuestion,
    },
    requestId,
  );

  const recommendations = raw.recommendations ?? [];
  const replyParts = [raw.explanation];
  if (recommendations.length > 0) {
    replyParts.push(
      `Recommendations:\n${recommendations.map((step) => `- ${step}`).join('\n')}`,
    );
  }
  if (raw.warning && raw.needs_expert_review === true) {
    replyParts.push(raw.warning);
  }

  return {
    reply: replyParts.join('\n\n'),
    citations: parseAgentSources(raw.sources ?? [], passages),
    // Live agent v1.0.0 does not yet return explicit refusal fields on /agent/assess.
    refused: false,
    refusal_reason: null,
  };
}
