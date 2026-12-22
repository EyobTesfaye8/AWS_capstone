import type { Request, Response } from 'express';
import * as scanService from '../services/scan.service';
import type { CreateScanBody, ListScansQuery } from '../validators/scan.validator';

export async function createScanHandler(req: Request, res: Response): Promise<void> {
  const { farmId } = req.validated!.params as { farmId: string };
  const body = (req.validated?.body ?? {}) as CreateScanBody;
  const scan = await scanService.createScan({
    userId: req.user!.id,
    farmId,
    file: req.file,
    farmerNotes: body.farmer_notes,
    requestId: req.requestId,
  });
  res.status(201).json({ data: scan });
}

export async function listFarmScansHandler(req: Request, res: Response): Promise<void> {
  const { farmId } = req.validated!.params as { farmId: string };
  const query = req.validated!.query as ListScansQuery;
  const result = await scanService.listFarmScans(req.user!.id, farmId, query);
  res.status(200).json(result);
}

export async function listAllUserScansHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as ListScansQuery;
  const result = await scanService.listAllUserScans(req.user!.id, query);
  res.status(200).json(result);
}

export async function getScanHandler(req: Request, res: Response): Promise<void> {
  const { scanId } = req.validated!.params as { scanId: string };
  const scan = await scanService.getOwnedScan(req.user!.id, scanId);
  res.status(200).json({ data: scan });
}
