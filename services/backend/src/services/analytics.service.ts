import { env } from '../config/env';
import { getDependenciesHealth } from '../controllers/health.controller';
import * as analyticsRepository from '../repositories/analytics.repository';
import type {
  DiseaseFrequencyItem,
  OutbreakTrendPoint,
  RegionRiskSummary,
  RiskLevel,
  SystemMetricsDto,
} from '../types/analytics.types';
import type {
  DiseaseFrequencyQuery,
  RegionsQuery,
  TrendInterval,
  TrendsQuery,
} from '../validators/analytics.validator';

export interface DiseaseFrequencyResponse {
  range: { from: string; to: string };
  total_scans: number;
  items: DiseaseFrequencyItem[];
}

export interface OutbreakTrendsResponse {
  interval: TrendInterval;
  range: { from: string; to: string };
  points: OutbreakTrendPoint[];
}

export interface RegionSummariesResponse {
  range: { from: string; to: string };
  regions: RegionRiskSummary[];
}

function bytesToMb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export function computeRegionRiskLevel(
  summary: {
    diseased_scans: number;
    escalated_scans: number;
    avg_humidity_pct: number | null;
  },
  humidityThreshold: number = env.ALERT_HUMIDITY_PCT,
): RiskLevel {
  if (summary.diseased_scans >= 5 || summary.escalated_scans >= 3) {
    return 'high';
  }
  if (
    summary.diseased_scans >= 2 ||
    (summary.avg_humidity_pct !== null && summary.avg_humidity_pct >= humidityThreshold)
  ) {
    return 'moderate';
  }
  return 'low';
}

export async function getDiseaseFrequency(
  query: DiseaseFrequencyQuery,
): Promise<DiseaseFrequencyResponse> {
  const rows = await analyticsRepository.getDiseaseFrequency({
    region: query.region,
    cropType: query.crop_type,
    from: query.from,
    to: query.to,
  });

  const totalScans = rows.reduce((sum, row) => sum + row.count, 0);
  const items: DiseaseFrequencyItem[] = rows.map((row) => ({
    label: row.label,
    category: row.category,
    count: row.count,
    percentage: totalScans > 0 ? Number(((row.count / totalScans) * 100).toFixed(2)) : 0,
    avg_confidence: row.avg_confidence,
    escalated_count: row.escalated_count,
  }));

  return {
    range: { from: query.from, to: query.to },
    total_scans: totalScans,
    items,
  };
}

export async function getOutbreakTrends(query: TrendsQuery): Promise<OutbreakTrendsResponse> {
  const points = await analyticsRepository.getOutbreakTrends({
    interval: query.interval,
    region: query.region,
    cropType: query.crop_type,
    label: query.label,
    from: query.from,
    to: query.to,
  });

  return {
    interval: query.interval,
    range: { from: query.from, to: query.to },
    points,
  };
}

export async function getRegionSummaries(query: RegionsQuery): Promise<RegionSummariesResponse> {
  const rows = await analyticsRepository.getRegionSummaries({
    cropType: query.crop_type,
    from: query.from,
    to: query.to,
  });

  const regions: RegionRiskSummary[] = rows.map((row) => ({
    region: row.region,
    total_scans: row.total_scans,
    diseased_scans: row.diseased_scans,
    escalated_scans: row.escalated_scans,
    affected_farm_count: row.affected_farm_count,
    dominant_condition: row.dominant_condition,
    avg_humidity_pct: row.avg_humidity_pct,
    risk_level: computeRegionRiskLevel(row),
  }));

  return {
    range: { from: query.from, to: query.to },
    regions,
  };
}

export async function getSystemMetrics(): Promise<SystemMetricsDto> {
  const [counts, dependencies] = await Promise.all([
    analyticsRepository.getSystemCounts(),
    getDependenciesHealth(),
  ]);
  const memory = process.memoryUsage();

  return {
    uptime_seconds: Math.floor(process.uptime()),
    memory_mb: {
      rss: bytesToMb(memory.rss),
      heap_used: bytesToMb(memory.heapUsed),
      heap_total: bytesToMb(memory.heapTotal),
    },
    counts,
    dependencies,
    generated_at: new Date().toISOString(),
  };
}
