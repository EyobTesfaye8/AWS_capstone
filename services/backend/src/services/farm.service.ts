import * as farmRepository from '../repositories/farm.repository';
import type { FarmRecord } from '../types/farm.types';
import { toPaginationMeta, type PaginationMeta } from '../validators/common.validator';
import type {
  CreateFarmBody,
  ListFarmsQuery,
  UpdateFarmBody,
} from '../validators/farm.validator';
import { NotFoundError } from '../utils/errors.util';

export async function createFarm(userId: string, input: CreateFarmBody): Promise<FarmRecord> {
  return farmRepository.createFarm({
    userId,
    farmName: input.farm_name,
    region: input.region,
    latitude: input.latitude,
    longitude: input.longitude,
    cropType: input.crop_type,
    plantingStage: input.planting_stage ?? null,
  });
}

export async function listFarms(
  userId: string,
  query: ListFarmsQuery,
): Promise<{ data: FarmRecord[]; pagination: PaginationMeta }> {
  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await farmRepository.listFarmsByUser({
    userId,
    region: query.region,
    cropType: query.crop_type,
    limit: query.limit,
    offset,
  });

  return {
    data: rows,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function getOwnedFarm(userId: string, farmId: string): Promise<FarmRecord> {
  const farm = await farmRepository.findFarmByIdAndUser(farmId, userId);
  if (!farm) {
    throw new NotFoundError('Farm not found', 'NOT_FOUND');
  }
  return farm;
}

export async function updateOwnedFarm(
  userId: string,
  farmId: string,
  input: UpdateFarmBody,
): Promise<FarmRecord> {
  const farm = await farmRepository.updateFarmByIdAndUser(farmId, userId, input);
  if (!farm) {
    throw new NotFoundError('Farm not found', 'NOT_FOUND');
  }
  return farm;
}

export async function deleteOwnedFarm(userId: string, farmId: string): Promise<void> {
  const deleted = await farmRepository.deleteFarmByIdAndUser(farmId, userId);
  if (!deleted) {
    throw new NotFoundError('Farm not found', 'NOT_FOUND');
  }
}
