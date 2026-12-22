import { z } from 'zod';
import {
  optionalIsoDateSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common.validator';

export const SCAN_STATUSES = ['completed', 'escalated', 'resolved'] as const;

export const scanIdParamSchema = z.object({
  scanId: uuidSchema,
});

export const createScanBodySchema = z.object({
  farmer_notes: z.string().trim().max(1000).optional(),
});

export const listScansQuerySchema = paginationQuerySchema.extend({
  status: z.enum(SCAN_STATUSES).optional(),
  needs_expert_escalation: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  farm_id: uuidSchema.optional(),
  crop_type: z.string().trim().min(1).max(60).toLowerCase().optional(),
  from: optionalIsoDateSchema,
  to: optionalIsoDateSchema,
});

export type ScanIdParam = z.infer<typeof scanIdParamSchema>;
export type CreateScanBody = z.infer<typeof createScanBodySchema>;
export type ListScansQuery = z.infer<typeof listScansQuerySchema>;
