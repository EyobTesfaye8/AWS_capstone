import { z } from 'zod';

export const USER_ROLES = ['farmer', 'agronomist', 'admin'] as const;
export const PLANTING_STAGES = [
  'seedling',
  'vegetative',
  'flowering',
  'fruiting',
  'harvest',
  'dormant',
] as const;

export const uuidSchema = z.string().uuid('Invalid UUID identifier');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export function toPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    total_pages: Math.max(1, Math.ceil(total / limit)),
  };
}

export const optionalIsoDateSchema = z
  .string()
  .datetime({ offset: true })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected ISO date (YYYY-MM-DD or ISO-8601 timestamp)'))
  .optional();
