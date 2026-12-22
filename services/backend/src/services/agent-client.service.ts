import { z } from 'zod';
import { servicesConfig } from '../config/services';
import type {
  AgentChatResponse,
  AgentDiagnosisResponse,
  CvServiceResponse,
} from '../types/scan.types';
import type { WeatherSnapshot } from '../types/weather.types';
import { ServiceUnavailableError } from '../utils/errors.util';
import { fetchJsonValidated } from '../utils/http-client.util';

export interface AgentScanContext {
  farm_region: string;
  crop_type: string;
  planting_stage: string | null;
  farmer_notes: string | null;
}

const citationSchema = z.object({
  source_title: z.string(),
  source_url: z.string(),
});

const rawAgentDiagnosisSchema = z.object({
  diagnosis_summary: z.string(),
  needs_expert_escalation: z.boolean(),
  treatment_steps: z.array(z.string()),
  dosage_and_timing: z.string().nullable().optional(),
  preventive_measures: z.array(z.string()).optional(),
  uncertainty_notice: z.string().nullable().optional(),
  citations: z.array(citationSchema),
});

const rawAgentChatSchema = z.object({
  reply: z.string(),
  citations: z.array(citationSchema).optional(),
  refused: z.boolean().optional(),
  refusal_reason: z.string().nullable().optional(),
});

function assertAgentConfigured(): void {
  if (!servicesConfig.agent.isConfigured) {
    throw new ServiceUnavailableError('Agent service is not configured', 'UPSTREAM_NOT_CONFIGURED');
  }
}

export async function generateDiagnosis(
  payload: {
    scan_context: AgentScanContext;
    cv_result: CvServiceResponse;
    weather: WeatherSnapshot;
    confidence_threshold: number;
  },
  requestId?: string,
): Promise<AgentDiagnosisResponse> {
  assertAgentConfigured();

  const raw = await fetchJsonValidated(
    `${servicesConfig.agent.baseUrl}/diagnose`,
    rawAgentDiagnosisSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: servicesConfig.agent.timeoutMs,
      serviceName: servicesConfig.agent.name,
      requestId,
    },
  );

  return {
    diagnosis_summary: raw.diagnosis_summary,
    needs_expert_escalation: raw.needs_expert_escalation,
    treatment_steps: raw.treatment_steps,
    dosage_and_timing: raw.dosage_and_timing ?? null,
    preventive_measures: raw.preventive_measures ?? [],
    uncertainty_notice: raw.uncertainty_notice ?? null,
    citations: raw.citations,
  };
}

export async function sendFollowUpChat(
  payload: {
    scan_context: AgentScanContext;
    cv_result: {
      label: string;
      category: string;
      confidence: number;
      crop: string | null;
      bounding_boxes: unknown[];
    };
    weather: WeatherSnapshot;
    treatment_plan: unknown;
    citations: unknown[];
    history: Array<{ sender: 'user' | 'assistant'; message_text: string }>;
    message: string;
  },
  requestId?: string,
): Promise<AgentChatResponse> {
  assertAgentConfigured();

  const raw = await fetchJsonValidated(
    `${servicesConfig.agent.baseUrl}/chat`,
    rawAgentChatSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: servicesConfig.agent.timeoutMs,
      serviceName: servicesConfig.agent.name,
      requestId,
    },
  );

  return {
    reply: raw.reply,
    citations: raw.citations ?? [],
    refused: raw.refused ?? false,
    refusal_reason: raw.refusal_reason ?? null,
  };
}
