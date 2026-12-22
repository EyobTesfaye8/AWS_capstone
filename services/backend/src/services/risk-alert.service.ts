import { env } from '../config/env';
import * as analyticsRepository from '../repositories/analytics.repository';
import type {
  PathogenWindowCountRow,
  RegionWeatherAverageRow,
} from '../repositories/analytics.repository';
import type { RiskAlert } from '../types/analytics.types';
import type { RiskAlertsQuery } from '../validators/analytics.validator';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface PathogenSpikeThresholds {
  minCount: number;
  multiplier: number;
  windowDays?: number;
}

export interface WeatherRiskThresholds {
  humidityPct: number;
  rainProbPct: number;
  tempMinC: number;
  tempMaxC: number;
  windowDays?: number;
}

export interface RiskAlertsResponse {
  window_days: number;
  generated_at: string;
  alerts: RiskAlert[];
}

export function evaluatePathogenSpikeAlerts(
  rows: PathogenWindowCountRow[],
  thresholds: PathogenSpikeThresholds,
  detectedAt: string = new Date().toISOString(),
): RiskAlert[] {
  const alerts: RiskAlert[] = [];

  for (const row of rows) {
    if (row.current_count < thresholds.minCount) {
      continue;
    }

    const ratio = row.previous_count > 0 ? row.current_count / row.previous_count : null;
    const isSpike = row.previous_count === 0 || (ratio !== null && ratio >= thresholds.multiplier);
    if (!isSpike) {
      continue;
    }

    const severity: RiskAlert['severity'] =
      row.current_count >= 2 * thresholds.minCount || (ratio !== null && ratio >= 3.0)
        ? 'high'
        : 'moderate';

    const roundedRatio = ratio === null ? null : Number(ratio.toFixed(2));
    const windowClause = thresholds.windowDays ? ` over the past ${thresholds.windowDays} days` : '';
    const comparisonClause =
      row.previous_count === 0
        ? 'from a baseline of 0 cases'
        : `up from ${row.previous_count} cases (${roundedRatio}x)`;

    const thresholdMetrics: Record<string, number> = {
      min_count: thresholds.minCount,
      multiplier: thresholds.multiplier,
    };
    if (thresholds.windowDays !== undefined) {
      thresholdMetrics.window_days = thresholds.windowDays;
    }

    alerts.push({
      type: 'pathogen_spike',
      severity,
      region: row.region,
      title: `Pathogen spike detected: ${row.condition} in ${row.region}`,
      message: `${row.current_count} confirmed or detected "${row.condition}" cases reported in ${row.region}${windowClause}, ${comparisonClause}.`,
      condition: row.condition,
      metrics: {
        current_count: row.current_count,
        previous_count: row.previous_count,
        ratio: roundedRatio,
      },
      thresholds: thresholdMetrics,
      detected_at: detectedAt,
    });
  }

  return alerts;
}

export function evaluateWeatherRiskAlerts(
  rows: RegionWeatherAverageRow[],
  thresholds: WeatherRiskThresholds,
  detectedAt: string = new Date().toISOString(),
): RiskAlert[] {
  const alerts: RiskAlert[] = [];

  for (const row of rows) {
    if (row.avg_humidity_pct < thresholds.humidityPct) {
      continue;
    }

    const highRainProb = row.avg_precip_prob_pct >= thresholds.rainProbPct;
    const inTempBand =
      row.avg_temp_c >= thresholds.tempMinC && row.avg_temp_c <= thresholds.tempMaxC;

    if (!highRainProb && !inTempBand) {
      continue;
    }

    const severity: RiskAlert['severity'] =
      (highRainProb && inTempBand) || row.avg_humidity_pct >= 90 ? 'high' : 'moderate';

    const drivers: string[] = [`humidity ${row.avg_humidity_pct}%`];
    if (highRainProb) {
      drivers.push(`precipitation probability ${row.avg_precip_prob_pct}%`);
    }
    if (inTempBand) {
      drivers.push(`temperature ${row.avg_temp_c}°C`);
    }

    const windowClause = thresholds.windowDays ? ` (last ${thresholds.windowDays} days)` : '';
    const thresholdMetrics: Record<string, number> = {
      humidity_pct: thresholds.humidityPct,
      rain_prob_pct: thresholds.rainProbPct,
      temp_min_c: thresholds.tempMinC,
      temp_max_c: thresholds.tempMaxC,
    };
    if (thresholds.windowDays !== undefined) {
      thresholdMetrics.window_days = thresholds.windowDays;
    }

    alerts.push({
      type: 'weather_risk',
      severity,
      region: row.region,
      title: `Weather-driven disease risk in ${row.region}`,
      message: `Favorable outbreak conditions observed in ${row.region}${windowClause}: average ${drivers.join(', ')} across ${row.sample_count} scan snapshots.`,
      metrics: {
        avg_humidity_pct: row.avg_humidity_pct,
        avg_precip_prob_pct: row.avg_precip_prob_pct,
        avg_temp_c: row.avg_temp_c,
        sample_count: row.sample_count,
      },
      thresholds: thresholdMetrics,
      detected_at: detectedAt,
    });
  }

  return alerts;
}

export async function getRiskAlerts(query: RiskAlertsQuery): Promise<RiskAlertsResponse> {
  const windowDays = query.window_days ?? env.ALERT_WINDOW_DAYS;
  const now = new Date();
  const windowMs = windowDays * MS_PER_DAY;
  const currentEnd = now;
  const currentStart = new Date(now.getTime() - windowMs);
  const prevStart = new Date(currentStart.getTime() - windowMs);
  const detectedAt = now.toISOString();

  const [spikeRows, weatherRows] = await Promise.all([
    analyticsRepository.getPathogenWindowCounts({
      region: query.region,
      currentStart,
      currentEnd,
      prevStart,
    }),
    analyticsRepository.getRecentRegionWeatherAverages({
      region: query.region,
      since: currentStart,
    }),
  ]);

  const spikeAlerts = evaluatePathogenSpikeAlerts(
    spikeRows,
    {
      minCount: env.ALERT_SPIKE_MIN_COUNT,
      multiplier: env.ALERT_SPIKE_MULTIPLIER,
      windowDays,
    },
    detectedAt,
  );

  const weatherAlerts = evaluateWeatherRiskAlerts(
    weatherRows,
    {
      humidityPct: env.ALERT_HUMIDITY_PCT,
      rainProbPct: env.ALERT_RAIN_PROB_PCT,
      tempMinC: env.ALERT_TEMP_MIN_C,
      tempMaxC: env.ALERT_TEMP_MAX_C,
      windowDays,
    },
    detectedAt,
  );

  const severityOrder: Record<RiskAlert['severity'], number> = {
    high: 0,
    moderate: 1,
  };

  const alerts = [...spikeAlerts, ...weatherAlerts].sort((a, b) => {
    const severityDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDiff !== 0) {
      return severityDiff;
    }
    const regionDiff = a.region.localeCompare(b.region);
    if (regionDiff !== 0) {
      return regionDiff;
    }
    return a.type.localeCompare(b.type);
  });

  return {
    window_days: windowDays,
    generated_at: detectedAt,
    alerts,
  };
}
