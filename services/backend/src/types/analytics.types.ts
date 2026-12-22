import type { CvCategory } from './scan.types';
import type { DependencyStatus } from '../controllers/health.controller';

export interface DiseaseFrequencyItem {
  label: string;
  category: CvCategory;
  count: number;
  percentage: number;
  avg_confidence: number;
  escalated_count: number;
}

export interface OutbreakTrendPoint {
  period: string;
  label: string;
  region: string;
  count: number;
}

export type RiskLevel = 'low' | 'moderate' | 'high';

export interface RegionRiskSummary {
  region: string;
  total_scans: number;
  diseased_scans: number;
  escalated_scans: number;
  affected_farm_count: number;
  dominant_condition: string | null;
  avg_humidity_pct: number | null;
  risk_level: RiskLevel;
}

export interface RiskAlert {
  type: 'pathogen_spike' | 'weather_risk';
  severity: 'moderate' | 'high';
  region: string;
  title: string;
  message: string;
  condition?: string;
  metrics: Record<string, number | string | null>;
  thresholds: Record<string, number>;
  detected_at: string;
}

export interface SystemMetricsDto {
  uptime_seconds: number;
  memory_mb: {
    rss: number;
    heap_used: number;
    heap_total: number;
  };
  counts: {
    users_by_role: Record<string, number>;
    total_farms: number;
    total_scans: number;
    scans_last_24h: number;
    open_escalations: number;
    resolved_escalations: number;
  };
  dependencies: {
    database: DependencyStatus;
    cv_service: DependencyStatus;
    agent_service: DependencyStatus;
    rag_service: DependencyStatus;
  };
  generated_at: string;
}
