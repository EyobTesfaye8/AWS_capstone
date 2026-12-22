import { z } from 'zod';
import { env } from '../config/env';
import { optionalIsoDateSchema } from './common.validator';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_ANALYTICS_RANGE_DAYS = 30;
export const MAX_ANALYTICS_RANGE_DAYS = 366;
export const TREND_INTERVALS = ['day', 'week', 'month'] as const;

function parseDateValue(value: string, bound: 'start' | 'end'): Date | null {
  if (DATE_ONLY_REGEX.test(value)) {
    const iso = bound === 'start' ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      return null;
    }
    return parsed;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseRawDate(value: string): Date | null {
  if (DATE_ONLY_REGEX.test(value)) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      return null;
    }
    return parsed;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function resolveDateRange(input: { from?: string; to?: string }): {
  fromDate: Date;
  toDate: Date;
  rawFrom: Date;
  rawTo: Date;
} | null {
  const now = new Date();

  const rawTo = input.to ? parseRawDate(input.to) : now;
  const toDate = input.to ? parseDateValue(input.to, 'end') : now;
  if (!rawTo || !toDate) {
    return null;
  }

  const defaultFrom = new Date(toDate.getTime() - DEFAULT_ANALYTICS_RANGE_DAYS * MS_PER_DAY);
  const rawFrom = input.from ? parseRawDate(input.from) : defaultFrom;
  const fromDate = input.from ? parseDateValue(input.from, 'start') : defaultFrom;
  if (!rawFrom || !fromDate) {
    return null;
  }

  return { fromDate, toDate, rawFrom, rawTo };
}

function refineDateRange(data: { from?: string; to?: string }, ctx: z.RefinementCtx): void {
  const rawFrom = data.from ? parseRawDate(data.from) : null;
  if (data.from && !rawFrom) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Invalid "from" date',
    });
    return;
  }

  const rawTo = data.to ? parseRawDate(data.to) : null;
  if (data.to && !rawTo) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'Invalid "to" date',
    });
    return;
  }

  const resolved = resolveDateRange(data);
  if (!resolved) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Invalid date range',
    });
    return;
  }

  if (resolved.rawFrom.getTime() > resolved.rawTo.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Start date (from) must be less than or equal to end date (to)',
    });
    return;
  }

  if (resolved.rawTo.getTime() - resolved.rawFrom.getTime() > MAX_ANALYTICS_RANGE_DAYS * MS_PER_DAY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: `Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days`,
    });
  }
}

function normalizeDateRange<T extends { from?: string; to?: string }>(
  data: T,
): Omit<T, 'from' | 'to'> & { from: string; to: string } {
  const resolved = resolveDateRange(data);
  if (!resolved) {
    const now = new Date();
    return {
      ...data,
      from: new Date(now.getTime() - DEFAULT_ANALYTICS_RANGE_DAYS * MS_PER_DAY).toISOString(),
      to: now.toISOString(),
    };
  }

  return {
    ...data,
    from: resolved.fromDate.toISOString(),
    to: resolved.toDate.toISOString(),
  };
}

const optionalRegionSchema = z.string().trim().min(1).max(100).toLowerCase().optional();
const optionalCropTypeSchema = z.string().trim().min(1).max(60).toLowerCase().optional();
const optionalLabelSchema = z.string().trim().min(1).max(150).toLowerCase().optional();

export const diseaseFrequencyQuerySchema = z
  .object({
    region: optionalRegionSchema,
    crop_type: optionalCropTypeSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
  })
  .superRefine(refineDateRange)
  .transform(normalizeDateRange);

export const trendsQuerySchema = z
  .object({
    interval: z.enum(TREND_INTERVALS).default('day'),
    region: optionalRegionSchema,
    crop_type: optionalCropTypeSchema,
    label: optionalLabelSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
  })
  .superRefine(refineDateRange)
  .transform(normalizeDateRange);

export const regionsQuerySchema = z
  .object({
    crop_type: optionalCropTypeSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
  })
  .superRefine(refineDateRange)
  .transform(normalizeDateRange);

export const riskAlertsQuerySchema = z.object({
  region: optionalRegionSchema,
  window_days: z.coerce.number().int().min(1).max(30).default(env.ALERT_WINDOW_DAYS),
});

export type TrendInterval = (typeof TREND_INTERVALS)[number];
export type DiseaseFrequencyQuery = z.infer<typeof diseaseFrequencyQuerySchema>;
export type TrendsQuery = z.infer<typeof trendsQuerySchema>;
export type RegionsQuery = z.infer<typeof regionsQuerySchema>;
export type RiskAlertsQuery = z.infer<typeof riskAlertsQuerySchema>;
