import { query } from '../db/pool';
import type { CvCategory } from '../types/scan.types';
import type { TrendInterval } from '../validators/analytics.validator';

const EFFECTIVE_LABEL_SQL = 'COALESCE(er.verified_diagnosis, s.cv_label)';
const NUMERIC_TEXT_REGEX_SQL = "'^-?[0-9]+(\\.[0-9]+)?$'";

const SAFE_HUMIDITY_SQL = `CASE
  WHEN s.weather_json->>'status' = 'ok'
    AND (s.weather_json->>'relative_humidity_pct') ~ ${NUMERIC_TEXT_REGEX_SQL}
  THEN (s.weather_json->>'relative_humidity_pct')::double precision
  ELSE NULL
END`;

const SAFE_PRECIP_PROB_SQL = `CASE
  WHEN s.weather_json->>'status' = 'ok'
    AND (s.weather_json->>'precipitation_probability_pct') ~ ${NUMERIC_TEXT_REGEX_SQL}
  THEN (s.weather_json->>'precipitation_probability_pct')::double precision
  ELSE NULL
END`;

const SAFE_TEMP_SQL = `CASE
  WHEN s.weather_json->>'status' = 'ok'
    AND (s.weather_json->>'temperature_c') ~ ${NUMERIC_TEXT_REGEX_SQL}
  THEN (s.weather_json->>'temperature_c')::double precision
  ELSE NULL
END`;

function resolvePeriodTruncExpression(interval: TrendInterval): string {
  switch (interval) {
    case 'day':
      return "DATE_TRUNC('day', s.created_at AT TIME ZONE 'UTC')";
    case 'week':
      return "DATE_TRUNC('week', s.created_at AT TIME ZONE 'UTC')";
    case 'month':
      return "DATE_TRUNC('month', s.created_at AT TIME ZONE 'UTC')";
  }
}

export interface DiseaseFrequencyFilters {
  region?: string;
  cropType?: string;
  from: string | Date;
  to: string | Date;
}

export interface DiseaseFrequencyRow {
  label: string;
  category: CvCategory;
  count: number;
  avg_confidence: number;
  escalated_count: number;
}

export interface OutbreakTrendsFilters {
  interval: TrendInterval;
  region?: string;
  cropType?: string;
  label?: string;
  from: string | Date;
  to: string | Date;
}

export interface OutbreakTrendRow {
  period: string;
  label: string;
  region: string;
  count: number;
}

export interface RegionSummariesFilters {
  cropType?: string;
  from: string | Date;
  to: string | Date;
}

export interface RegionSummaryRow {
  region: string;
  total_scans: number;
  diseased_scans: number;
  escalated_scans: number;
  affected_farm_count: number;
  dominant_condition: string | null;
  avg_humidity_pct: number | null;
}

export interface PathogenWindowFilters {
  region?: string;
  currentStart: string | Date;
  currentEnd: string | Date;
  prevStart: string | Date;
}

export interface PathogenWindowCountRow {
  region: string;
  condition: string;
  current_count: number;
  previous_count: number;
}

export interface RegionWeatherFilters {
  region?: string;
  since: string | Date;
}

export interface RegionWeatherAverageRow {
  region: string;
  avg_humidity_pct: number;
  avg_precip_prob_pct: number;
  avg_temp_c: number;
  sample_count: number;
}

export interface SystemCounts {
  users_by_role: Record<string, number>;
  total_farms: number;
  total_scans: number;
  scans_last_24h: number;
  open_escalations: number;
  resolved_escalations: number;
}

export async function getDiseaseFrequency(
  filters: DiseaseFrequencyFilters,
): Promise<DiseaseFrequencyRow[]> {
  const conditions: string[] = ['s.created_at >= $1', 's.created_at <= $2'];
  const params: unknown[] = [filters.from, filters.to];

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(f.region) = LOWER($${params.length})`);
  }

  if (filters.cropType) {
    params.push(filters.cropType);
    conditions.push(`LOWER(f.crop_type) = LOWER($${params.length})`);
  }

  const result = await query<{
    label: string;
    category: CvCategory;
    count: number | string;
    avg_confidence: number | string;
    escalated_count: number | string;
  }>(
    `SELECT
       ${EFFECTIVE_LABEL_SQL} AS label,
       s.cv_category AS category,
       COUNT(*)::int AS count,
       ROUND(AVG(s.confidence)::numeric, 4)::float8 AS avg_confidence,
       COUNT(*) FILTER (WHERE s.needs_expert_escalation = TRUE)::int AS escalated_count
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     LEFT JOIN expert_reviews er ON er.scan_id = s.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY ${EFFECTIVE_LABEL_SQL}, s.cv_category
     ORDER BY count DESC, label ASC`,
    params,
  );

  return result.rows.map((row) => ({
    label: row.label,
    category: row.category,
    count: Number(row.count),
    avg_confidence: Number(row.avg_confidence),
    escalated_count: Number(row.escalated_count),
  }));
}

export async function getOutbreakTrends(
  filters: OutbreakTrendsFilters,
): Promise<OutbreakTrendRow[]> {
  const periodExpr = resolvePeriodTruncExpression(filters.interval);
  const conditions: string[] = ['s.created_at >= $1', 's.created_at <= $2'];
  const params: unknown[] = [filters.from, filters.to];

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(f.region) = LOWER($${params.length})`);
  }

  if (filters.cropType) {
    params.push(filters.cropType);
    conditions.push(`LOWER(f.crop_type) = LOWER($${params.length})`);
  }

  if (filters.label) {
    params.push(filters.label);
    conditions.push(`LOWER(${EFFECTIVE_LABEL_SQL}) = LOWER($${params.length})`);
  }

  const result = await query<{
    period: string;
    label: string;
    region: string;
    count: number | string;
  }>(
    `SELECT
       TO_CHAR(${periodExpr}, 'YYYY-MM-DD') AS period,
       ${EFFECTIVE_LABEL_SQL} AS label,
       LOWER(f.region) AS region,
       COUNT(*)::int AS count
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     LEFT JOIN expert_reviews er ON er.scan_id = s.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY ${periodExpr}, ${EFFECTIVE_LABEL_SQL}, LOWER(f.region)
     ORDER BY ${periodExpr} ASC, count DESC, region ASC, label ASC`,
    params,
  );

  return result.rows.map((row) => ({
    period: row.period,
    label: row.label,
    region: row.region,
    count: Number(row.count),
  }));
}

export async function getRegionSummaries(
  filters: RegionSummariesFilters,
): Promise<RegionSummaryRow[]> {
  const conditions: string[] = ['s.created_at >= $1', 's.created_at <= $2'];
  const params: unknown[] = [filters.from, filters.to];

  if (filters.cropType) {
    params.push(filters.cropType);
    conditions.push(`LOWER(f.crop_type) = LOWER($${params.length})`);
  }

  const result = await query<{
    region: string;
    total_scans: number | string;
    diseased_scans: number | string;
    escalated_scans: number | string;
    affected_farm_count: number | string;
    dominant_condition: string | null;
    avg_humidity_pct: number | string | null;
  }>(
    `WITH filtered_scans AS (
       SELECT
         LOWER(f.region) AS region,
         s.farm_id,
         s.cv_category,
         s.needs_expert_escalation,
         ${EFFECTIVE_LABEL_SQL} AS effective_label,
         ${SAFE_HUMIDITY_SQL} AS humidity_pct
       FROM scans s
       INNER JOIN farms f ON f.id = s.farm_id
       LEFT JOIN expert_reviews er ON er.scan_id = s.id
       WHERE ${conditions.join(' AND ')}
     ),
     region_totals AS (
       SELECT
         region,
         COUNT(*)::int AS total_scans,
         COUNT(*) FILTER (
           WHERE LOWER(effective_label) <> 'healthy' AND cv_category <> 'healthy'
         )::int AS diseased_scans,
         COUNT(*) FILTER (WHERE needs_expert_escalation = TRUE)::int AS escalated_scans,
         COUNT(DISTINCT farm_id)::int AS affected_farm_count,
         ROUND(AVG(humidity_pct)::numeric, 2)::float8 AS avg_humidity_pct
       FROM filtered_scans
       GROUP BY region
     ),
     dominant_conditions AS (
       SELECT DISTINCT ON (region)
         region,
         effective_label AS dominant_condition
       FROM (
         SELECT
           region,
           effective_label,
           COUNT(*) AS condition_count
         FROM filtered_scans
         WHERE LOWER(effective_label) <> 'healthy' AND cv_category <> 'healthy'
         GROUP BY region, effective_label
       ) ranked
       ORDER BY region, condition_count DESC, effective_label ASC
     )
     SELECT
       rt.region,
       rt.total_scans,
       rt.diseased_scans,
       rt.escalated_scans,
       rt.affected_farm_count,
       dc.dominant_condition,
       rt.avg_humidity_pct
     FROM region_totals rt
     LEFT JOIN dominant_conditions dc ON dc.region = rt.region
     ORDER BY rt.diseased_scans DESC, rt.total_scans DESC, rt.region ASC`,
    params,
  );

  return result.rows.map((row) => ({
    region: row.region,
    total_scans: Number(row.total_scans),
    diseased_scans: Number(row.diseased_scans),
    escalated_scans: Number(row.escalated_scans),
    affected_farm_count: Number(row.affected_farm_count),
    dominant_condition: row.dominant_condition ?? null,
    avg_humidity_pct: row.avg_humidity_pct === null ? null : Number(row.avg_humidity_pct),
  }));
}

export async function getPathogenWindowCounts(
  filters: PathogenWindowFilters,
): Promise<PathogenWindowCountRow[]> {
  const conditions: string[] = [
    's.created_at >= $1',
    's.created_at <= $3',
    `LOWER(${EFFECTIVE_LABEL_SQL}) <> 'healthy'`,
    "s.cv_category <> 'healthy'",
  ];
  const params: unknown[] = [filters.prevStart, filters.currentStart, filters.currentEnd];

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(f.region) = LOWER($${params.length})`);
  }

  const result = await query<{
    region: string;
    condition: string;
    current_count: number | string;
    previous_count: number | string;
  }>(
    `SELECT
       LOWER(f.region) AS region,
       LOWER(${EFFECTIVE_LABEL_SQL}) AS condition,
       COUNT(*) FILTER (WHERE s.created_at >= $2 AND s.created_at <= $3)::int AS current_count,
       COUNT(*) FILTER (WHERE s.created_at >= $1 AND s.created_at < $2)::int AS previous_count
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     LEFT JOIN expert_reviews er ON er.scan_id = s.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY LOWER(f.region), LOWER(${EFFECTIVE_LABEL_SQL})
     HAVING COUNT(*) FILTER (WHERE s.created_at >= $2 AND s.created_at <= $3) > 0
     ORDER BY current_count DESC, region ASC, condition ASC`,
    params,
  );

  return result.rows.map((row) => ({
    region: row.region,
    condition: row.condition,
    current_count: Number(row.current_count),
    previous_count: Number(row.previous_count),
  }));
}

export async function getRecentRegionWeatherAverages(
  filters: RegionWeatherFilters,
): Promise<RegionWeatherAverageRow[]> {
  const conditions: string[] = [
    's.created_at >= $1',
    "s.weather_json->>'status' = 'ok'",
  ];
  const params: unknown[] = [filters.since];

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(f.region) = LOWER($${params.length})`);
  }

  const result = await query<{
    region: string;
    avg_humidity_pct: number | string;
    avg_precip_prob_pct: number | string;
    avg_temp_c: number | string;
    sample_count: number | string;
  }>(
    `WITH parsed_weather AS (
       SELECT
         LOWER(f.region) AS region,
         ${SAFE_HUMIDITY_SQL} AS humidity_pct,
         ${SAFE_PRECIP_PROB_SQL} AS precip_prob_pct,
         ${SAFE_TEMP_SQL} AS temp_c
       FROM scans s
       INNER JOIN farms f ON f.id = s.farm_id
       WHERE ${conditions.join(' AND ')}
     )
     SELECT
       region,
       ROUND(AVG(humidity_pct)::numeric, 2)::float8 AS avg_humidity_pct,
       ROUND(AVG(precip_prob_pct)::numeric, 2)::float8 AS avg_precip_prob_pct,
       ROUND(AVG(temp_c)::numeric, 2)::float8 AS avg_temp_c,
       COUNT(*)::int AS sample_count
     FROM parsed_weather
     WHERE humidity_pct IS NOT NULL
       AND precip_prob_pct IS NOT NULL
       AND temp_c IS NOT NULL
     GROUP BY region
     ORDER BY avg_humidity_pct DESC, region ASC`,
    params,
  );

  return result.rows.map((row) => ({
    region: row.region,
    avg_humidity_pct: Number(row.avg_humidity_pct),
    avg_precip_prob_pct: Number(row.avg_precip_prob_pct),
    avg_temp_c: Number(row.avg_temp_c),
    sample_count: Number(row.sample_count),
  }));
}

export async function getSystemCounts(): Promise<SystemCounts> {
  const [usersResult, farmsResult, scansResult] = await Promise.all([
    query<{ role: string; count: number | string }>(
      `SELECT role, COUNT(*)::int AS count FROM users GROUP BY role`,
    ),
    query<{ total_farms: number | string }>(
      `SELECT COUNT(*)::int AS total_farms FROM farms`,
    ),
    query<{
      total_scans: number | string;
      scans_last_24h: number | string;
      open_escalations: number | string;
      resolved_escalations: number | string;
    }>(
      `SELECT
         COUNT(*)::int AS total_scans,
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS scans_last_24h,
         COUNT(*) FILTER (WHERE status = 'escalated')::int AS open_escalations,
         COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved_escalations
       FROM scans`,
    ),
  ]);

  const usersByRole: Record<string, number> = {
    farmer: 0,
    agronomist: 0,
    admin: 0,
  };
  for (const row of usersResult.rows) {
    usersByRole[row.role] = Number(row.count);
  }

  const scanRow = scansResult.rows[0];

  return {
    users_by_role: usersByRole,
    total_farms: Number(farmsResult.rows[0]?.total_farms ?? 0),
    total_scans: Number(scanRow?.total_scans ?? 0),
    scans_last_24h: Number(scanRow?.scans_last_24h ?? 0),
    open_escalations: Number(scanRow?.open_escalations ?? 0),
    resolved_escalations: Number(scanRow?.resolved_escalations ?? 0),
  };
}
