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

const rawCvServiceResponseSchema = z.object({
  quality_passed: z.boolean(),
  quality_issue: z.string().nullable().optional(),
  crop: z.string().nullable().optional(),
  predictions: z.array(rawCvPredictionSchema),
});

export async function predictCropImage(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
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

  const raw = await fetchJsonValidated(
    `${servicesConfig.cv.baseUrl}/predict`,
    rawCvServiceResponseSchema,
    {
      method: 'POST',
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
