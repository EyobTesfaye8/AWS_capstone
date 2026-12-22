import type { Request, Response } from 'express';
import * as triageService from '../services/triage.service';
import type {
  ListTriageQuery,
  SubmitReviewBody,
  TriageScanIdParam,
} from '../validators/triage.validator';

export async function listTriageHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as ListTriageQuery;
  const result = await triageService.listTriageQueue(query);
  res.status(200).json(result);
}

export async function getTriageCaseHandler(req: Request, res: Response): Promise<void> {
  const { scanId } = req.validated!.params as TriageScanIdParam;
  const triageCase = await triageService.getTriageCase(scanId);
  res.status(200).json({ data: triageCase });
}

export async function submitReviewHandler(req: Request, res: Response): Promise<void> {
  const { scanId } = req.validated!.params as TriageScanIdParam;
  const body = req.validated!.body as SubmitReviewBody;
  const triageCase = await triageService.submitExpertReview(scanId, req.user!.id, body);
  res.status(201).json({ data: triageCase });
}
