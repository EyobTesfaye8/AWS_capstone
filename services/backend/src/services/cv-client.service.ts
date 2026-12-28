import { z } from 'zod';
import { servicesConfig } from '../config/services';
import type { CvCategory, CvServiceResponse } from '../types/scan.types';
import { BadGatewayError, ServiceUnavailableError } from '../utils/errors.util';
import { fetchJsonValidated } from '../utils/http-client.util';

const cvCategoryEnumSchema = z.enum([
  'fungal',
  'bacterial',
  'viral',
  'pest',
  'nutrient_deficiency',
  'healthy',
  'unknown',
]);

function parseNormalizedCategory(value: string): CvCategory | null {
  const normalized = value.trim().toLowerCase();
  const mapped = normalized === 'nutrient deficiency' ? 'nutrient_deficiency' : normalized;
  const parsed = cvCategoryEnumSchema.safeParse(mapped);
  return parsed.success ? parsed.data : null;
}

const rawCvPredictionSchema = z.object({
  label: z.string(),
  category: z.string().refine((val) => parseNormalizedCategory(val) !== null, {
    message: 'Invalid CV prediction category',
  }),
  confidence: z.number().finite().min(0).max(1),
  bbox: z.tuple([
    z.number().finite(),
    z.number().finite(),
    z.number().finite(),
    z.number().finite(),
  ]),
});

const rawCvQualityMetricsSchema = z.object({
  width: z.number().finite(),
  height: z.number().finite(),
  blur_laplacian: z.number().finite(),
  mean_brightness: z.number().finite(),
  file_size_bytes: z.number().finite(),
});

const rawCvServiceResponseSchema = z.object({
  quality_passed: z.boolean(),
  quality_issue: z.string().nullable().optional(),
  crop: z.string().nullable().optional(),
  severity_pct: z.number().finite().min(0).max(100).optional(),
  needs_expert_escalation: z.boolean().optional(),
  model_mode: z.string().optional(),
  metrics: rawCvQualityMetricsSchema.nullable().optional(),
  predictions: z.array(rawCvPredictionSchema),
});

export async function predictCropImage(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  cropHint?: string;
  requestId?: string;
}): Promise<CvServiceResponse> {
  if (!servicesConfig.cv.isConfigured) {
    throw new ServiceUnavailableError('CV service is not configured', 'UPSTREAM_NOT_CONFIGURED');
  }

  const formData = new FormData();
  formData.append(
    'image',
    new Blob([new Uint8Array(params.buffer)], { type: params.mimeType }),
    params.filename,
  );

  // Send farm crop hint for Stage-2 logit masking.
  // Do NOT pass backend's CONFIDENCE_THRESHOLD (0.70) as cv-service's
  // confidence_threshold field — that controls YOLO's box-proposal cutoff (0.25).
  const trimmedHint = params.cropHint?.trim();
  if (trimmedHint) {
    formData.append('crop_hint', trimmedHint);
  }

  const headers: Record<string, string> = {};
  if (servicesConfig.cv.apiKey) {
    headers['X-API-Key'] = servicesConfig.cv.apiKey;
  }

  const raw = await fetchJsonValidated(
    `${servicesConfig.cv.baseUrl}/predict`,
    rawCvServiceResponseSchema,
    {
      method: 'POST',
      headers,
      body: formData,
      timeoutMs: servicesConfig.cv.timeoutMs,
      serviceName: servicesConfig.cv.name,
      requestId: params.requestId,
    },
  );

  return {
    quality_passed: raw.quality_passed,
    quality_issue: raw.quality_issue ?? null,
    crop: raw.crop ?? null,
    ...(raw.severity_pct !== undefined ? { severity_pct: raw.severity_pct } : {}),
    ...(raw.needs_expert_escalation !== undefined
      ? { needs_expert_escalation: raw.needs_expert_escalation }
      : {}),
    ...(raw.model_mode !== undefined ? { model_mode: raw.model_mode } : {}),
    ...(raw.metrics !== undefined ? { metrics: raw.metrics } : {}),
    predictions: raw.predictions.map((prediction) => {
      const category = parseNormalizedCategory(prediction.category);
      if (category === null) {
        throw new BadGatewayError(
          `${servicesConfig.cv.name} returned invalid prediction category`,
          'UPSTREAM_BAD_RESPONSE',
        );
      }
      return {
        label: prediction.label,
        category,
        confidence: prediction.confidence,
        bbox: prediction.bbox,
      };
    }),
  };
}
