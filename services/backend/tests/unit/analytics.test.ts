import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env';
import { computeRegionRiskLevel } from '../../src/services/analytics.service';
import {
  evaluatePathogenSpikeAlerts,
  evaluateWeatherRiskAlerts,
} from '../../src/services/risk-alert.service';
import {
  DEFAULT_ANALYTICS_RANGE_DAYS,
  diseaseFrequencyQuerySchema,
  regionsQuerySchema,
  riskAlertsQuerySchema,
  trendsQuerySchema,
} from '../../src/validators/analytics.validator';

const FIXED_TIMESTAMP = '2026-12-22T12:00:00.000Z';

describe('evaluatePathogenSpikeAlerts', () => {
  const thresholds = { minCount: 3, multiplier: 2.0, windowDays: 7 };

  it('triggers moderate alert when baseline is 0 and count meets minCount but is below 2x minCount', () => {
    const alerts = evaluatePathogenSpikeAlerts(
      [{ region: 'oromia', condition: 'late blight', current_count: 3, previous_count: 0 }],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      type: 'pathogen_spike',
      severity: 'moderate',
      region: 'oromia',
      condition: 'late blight',
      metrics: { current_count: 3, previous_count: 0, ratio: null },
      detected_at: FIXED_TIMESTAMP,
    });
  });

  it('triggers high alert when baseline is 0 and count is at least 2x minCount', () => {
    const alerts = evaluatePathogenSpikeAlerts(
      [{ region: 'amhara', condition: 'rust', current_count: 6, previous_count: 0 }],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('high');
  });

  it('respects multiplier boundary (below does not trigger, exact triggers moderate, 3x triggers high)', () => {
    const alerts = evaluatePathogenSpikeAlerts(
      [
        { region: 'r1', condition: 'blight', current_count: 3, previous_count: 2 }, // 1.5x -> skip
        { region: 'r2', condition: 'blight', current_count: 4, previous_count: 2 }, // 2.0x -> moderate
        { region: 'r3', condition: 'blight', current_count: 3, previous_count: 1 }, // 3.0x -> high
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(2);
    expect(alerts.find((a) => a.region === 'r1')).toBeUndefined();
    expect(alerts.find((a) => a.region === 'r2')?.severity).toBe('moderate');
    expect(alerts.find((a) => a.region === 'r3')?.severity).toBe('high');
  });

  it('does not trigger when current_count is below minCount even with baseline 0', () => {
    const alerts = evaluatePathogenSpikeAlerts(
      [{ region: 'oromia', condition: 'mildew', current_count: 2, previous_count: 0 }],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toEqual([]);
  });
});

describe('evaluateWeatherRiskAlerts', () => {
  const thresholds = {
    humidityPct: 80,
    rainProbPct: 60,
    tempMinC: 15,
    tempMaxC: 30,
    windowDays: 7,
  };

  it('triggers moderate alert when high humidity combines with high rain probability only', () => {
    const alerts = evaluateWeatherRiskAlerts(
      [
        {
          region: 'oromia',
          avg_humidity_pct: 82,
          avg_precip_prob_pct: 65,
          avg_temp_c: 12,
          sample_count: 4,
        },
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      type: 'weather_risk',
      severity: 'moderate',
      region: 'oromia',
      detected_at: FIXED_TIMESTAMP,
    });
  });

  it('triggers moderate alert when high humidity combines with temperature band only', () => {
    const alerts = evaluateWeatherRiskAlerts(
      [
        {
          region: 'sidama',
          avg_humidity_pct: 80,
          avg_precip_prob_pct: 20,
          avg_temp_c: 22,
          sample_count: 3,
        },
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('moderate');
  });

  it('triggers high alert when both rain probability and temperature band match', () => {
    const alerts = evaluateWeatherRiskAlerts(
      [
        {
          region: 'amhara',
          avg_humidity_pct: 85,
          avg_precip_prob_pct: 70,
          avg_temp_c: 24,
          sample_count: 5,
        },
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('high');
  });

  it('triggers high alert when humidity is >= 90 even with only one secondary factor', () => {
    const alerts = evaluateWeatherRiskAlerts(
      [
        {
          region: 'tigray',
          avg_humidity_pct: 90,
          avg_precip_prob_pct: 10,
          avg_temp_c: 20,
          sample_count: 2,
        },
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('high');
  });

  it('does not trigger when humidity is below threshold or neither rain nor temp band matches', () => {
    const alerts = evaluateWeatherRiskAlerts(
      [
        {
          region: 'dry-high',
          avg_humidity_pct: 79.9,
          avg_precip_prob_pct: 90,
          avg_temp_c: 22,
          sample_count: 4,
        },
        {
          region: 'humid-cold-dry',
          avg_humidity_pct: 88,
          avg_precip_prob_pct: 30,
          avg_temp_c: 10,
          sample_count: 4,
        },
      ],
      thresholds,
      FIXED_TIMESTAMP,
    );

    expect(alerts).toEqual([]);
  });
});

describe('computeRegionRiskLevel', () => {
  it('returns high when diseased_scans >= 5 or escalated_scans >= 3', () => {
    expect(
      computeRegionRiskLevel({ diseased_scans: 5, escalated_scans: 0, avg_humidity_pct: null }, 80),
    ).toBe('high');
    expect(
      computeRegionRiskLevel({ diseased_scans: 1, escalated_scans: 3, avg_humidity_pct: null }, 80),
    ).toBe('high');
  });

  it('returns moderate when diseased_scans >= 2 or avg_humidity_pct >= threshold', () => {
    expect(
      computeRegionRiskLevel({ diseased_scans: 2, escalated_scans: 0, avg_humidity_pct: 40 }, 80),
    ).toBe('moderate');
    expect(
      computeRegionRiskLevel({ diseased_scans: 0, escalated_scans: 0, avg_humidity_pct: 80 }, 80),
    ).toBe('moderate');
  });

  it('returns low when below all thresholds', () => {
    expect(
      computeRegionRiskLevel({ diseased_scans: 1, escalated_scans: 2, avg_humidity_pct: 79 }, 80),
    ).toBe('low');
    expect(
      computeRegionRiskLevel({ diseased_scans: 0, escalated_scans: 0, avg_humidity_pct: null }, 80),
    ).toBe('low');
  });
});

describe('analytics query validation', () => {
  it('defaults to a 30-day date range and lowercases filters', () => {
    const parsed = diseaseFrequencyQuerySchema.parse({
      region: '  Oromia ',
      crop_type: 'Tomato',
    });

    expect(parsed.region).toBe('oromia');
    expect(parsed.crop_type).toBe('tomato');
    const diffDays =
      (new Date(parsed.to).getTime() - new Date(parsed.from).getTime()) / (24 * 60 * 60 * 1000);
    expect(Math.round(diffDays)).toBe(DEFAULT_ANALYTICS_RANGE_DAYS);
  });

  it('accepts a 366-day range and rejects spans > 366 days', () => {
    const accepted = regionsQuerySchema.safeParse({
      from: '2025-01-01',
      to: '2026-01-02',
    });
    expect(accepted.success).toBe(true);

    const rejected = regionsQuerySchema.safeParse({
      from: '2025-01-01',
      to: '2026-01-03',
    });
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(rejected.error.issues.some((i) => i.message.includes('366'))).toBe(true);
    }
  });

  it('rejects from > to and defaults trends interval to day', () => {
    const reversed = trendsQuerySchema.safeParse({
      from: '2026-06-10',
      to: '2026-06-09',
    });
    expect(reversed.success).toBe(false);

    const valid = trendsQuerySchema.parse({
      label: 'Late Blight',
      from: '2026-06-01',
      to: '2026-06-05',
    });
    expect(valid.interval).toBe('day');
    expect(valid.label).toBe('late blight');
  });

  it('validates risk alerts query defaults and window_days bounds', () => {
    const defaults = riskAlertsQuerySchema.parse({ region: 'Amhara' });
    expect(defaults.region).toBe('amhara');
    expect(defaults.window_days).toBe(env.ALERT_WINDOW_DAYS);

    expect(riskAlertsQuerySchema.safeParse({ window_days: '0' }).success).toBe(false);
    expect(riskAlertsQuerySchema.safeParse({ window_days: '31' }).success).toBe(false);
    expect(riskAlertsQuerySchema.parse({ window_days: '14' }).window_days).toBe(14);
  });

  it('rejects invalid calendar dates', () => {
    expect(
      diseaseFrequencyQuerySchema.safeParse({ from: '2026-02-31', to: '2026-03-01' }).success,
    ).toBe(false);
  });
});
