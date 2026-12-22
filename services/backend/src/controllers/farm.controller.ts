import type { Request, Response } from 'express';
import * as farmService from '../services/farm.service';
import type {
  CreateFarmBody,
  ListFarmsQuery,
  UpdateFarmBody,
} from '../validators/farm.validator';

export async function createFarmHandler(req: Request, res: Response): Promise<void> {
  const body = req.validated!.body as CreateFarmBody;
  const farm = await farmService.createFarm(req.user!.id, body);
  res.status(201).json({ data: farm });
}

export async function listFarmsHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as ListFarmsQuery;
  const result = await farmService.listFarms(req.user!.id, query);
  res.status(200).json(result);
}

export async function getFarmHandler(req: Request, res: Response): Promise<void> {
  const { farmId } = req.validated!.params as { farmId: string };
  const farm = await farmService.getOwnedFarm(req.user!.id, farmId);
  res.status(200).json({ data: farm });
}

export async function updateFarmHandler(req: Request, res: Response): Promise<void> {
  const { farmId } = req.validated!.params as { farmId: string };
  const body = req.validated!.body as UpdateFarmBody;
  const farm = await farmService.updateOwnedFarm(req.user!.id, farmId, body);
  res.status(200).json({ data: farm });
}

export async function deleteFarmHandler(req: Request, res: Response): Promise<void> {
  const { farmId } = req.validated!.params as { farmId: string };
  await farmService.deleteOwnedFarm(req.user!.id, farmId);
  res.status(204).send();
}
