import type { Request, Response } from 'express';
import * as analyticsService from '../services/analytics.service';
import * as riskAlertService from '../services/risk-alert.service';
import type {
  DiseaseFrequencyQuery,
  RegionsQuery,
  RiskAlertsQuery,
  TrendsQuery,
} from '../validators/analytics.validator';

export async function getDiseaseFrequencyHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as DiseaseFrequencyQuery;
  const result = await analyticsService.getDiseaseFrequency(query);
  res.status(200).json({ data: result });
}

export async function getOutbreakTrendsHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as TrendsQuery;
  const result = await analyticsService.getOutbreakTrends(query);
  res.status(200).json({ data: result });
}

export async function getRegionSummariesHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as RegionsQuery;
  const result = await analyticsService.getRegionSummaries(query);
  res.status(200).json({ data: result });
}

export async function getRiskAlertsHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as RiskAlertsQuery;
  const result = await riskAlertService.getRiskAlerts(query);
  res.status(200).json({ data: result });
}

export async function getSystemMetricsHandler(_req: Request, res: Response): Promise<void> {
  const metrics = await analyticsService.getSystemMetrics();
  res.status(200).json({ data: metrics });
}
