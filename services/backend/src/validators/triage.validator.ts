import { z } from 'zod';
import {
  optionalIsoDateSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common.validator';

export const TRIAGE_STATUS_FILTERS = ['escalated', 'resolved', 'all'] as const;
export const REVIEW_DECISIONS = ['confirmed', 'corrected'] as const;

export const triageScanIdParamSchema = z.object({
  scanId: uuidSchema,
});

export const listTriageQuerySchema = paginationQuerySchema.extend({
  status: z.enum(TRIAGE_STATUS_FILTERS).default('escalated'),
  region: z.string().trim().min(1).max(100).toLowerCase().optional(),
  crop_type: z.string().trim().min(1).max(60).toLowerCase().optional(),
  from: optionalIsoDateSchema,
  to: optionalIsoDateSchema,
});

export const submitReviewBodySchema = z
  .object({
    decision: z.enum(REVIEW_DECISIONS),
    verified_diagnosis: z.string().trim().min(2).max(150),
    notes: z.string().trim().min(5).max(3000),
  })
  .strict();

export type TriageScanIdParam = z.infer<typeof triageScanIdParamSchema>;
export type ListTriageQuery = z.infer<typeof listTriageQuerySchema>;
export type SubmitReviewBody = z.infer<typeof submitReviewBodySchema>;
export type TriageStatusFilter = (typeof TRIAGE_STATUS_FILTERS)[number];
