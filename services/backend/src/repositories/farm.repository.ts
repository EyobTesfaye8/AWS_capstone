import { query } from '../db/pool';
import type { FarmRecord, PlantingStage } from '../types/farm.types';

const FARM_COLUMNS = `id, user_id, farm_name, region, latitude, longitude, crop_type, planting_stage, created_at, updated_at`;

export interface CreateFarmInput {
  userId: string;
  farmName: string;
  region: string;
  latitude: number;
  longitude: number;
  cropType: string;
  plantingStage: PlantingStage | null;
}

export interface UpdateFarmInput {
  farm_name?: string;
  region?: string;
  latitude?: number;
  longitude?: number;
  crop_type?: string;
  planting_stage?: PlantingStage | null;
}

export interface ListFarmsFilters {
  userId: string;
  region?: string;
  cropType?: string;
  limit: number;
  offset: number;
}

export async function createFarm(input: CreateFarmInput): Promise<FarmRecord> {
  const result = await query<FarmRecord>(
    `INSERT INTO farms (user_id, farm_name, region, latitude, longitude, crop_type, planting_stage)
     VALUES ($1, $2, LOWER($3), $4, $5, LOWER($6), $7)
     RETURNING ${FARM_COLUMNS}`,
    [
      input.userId,
      input.farmName,
      input.region,
      input.latitude,
      input.longitude,
      input.cropType,
      input.plantingStage,
    ],
  );
  return result.rows[0];
}

export async function listFarmsByUser(
  filters: ListFarmsFilters,
): Promise<{ rows: FarmRecord[]; total: number }> {
  const conditions: string[] = ['user_id = $1'];
  const params: unknown[] = [filters.userId];

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(region) = LOWER($${params.length})`);
  }

  if (filters.cropType) {
    params.push(filters.cropType);
    conditions.push(`LOWER(crop_type) = LOWER($${params.length})`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM farms ${whereClause}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);

  const dataParams = [...params, filters.limit, filters.offset];
  const rowsResult = await query<FarmRecord>(
    `SELECT ${FARM_COLUMNS}
     FROM farms
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: rowsResult.rows, total };
}

export async function findFarmByIdAndUser(
  farmId: string,
  userId: string,
): Promise<FarmRecord | null> {
  const result = await query<FarmRecord>(
    `SELECT ${FARM_COLUMNS}
     FROM farms
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [farmId, userId],
  );
  return result.rows[0] ?? null;
}

export async function updateFarmByIdAndUser(
  farmId: string,
  userId: string,
  input: UpdateFarmInput,
): Promise<FarmRecord | null> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (input.farm_name !== undefined) {
    params.push(input.farm_name);
    sets.push(`farm_name = $${params.length}`);
  }
  if (input.region !== undefined) {
    params.push(input.region);
    sets.push(`region = LOWER($${params.length})`);
  }
  if (input.latitude !== undefined) {
    params.push(input.latitude);
    sets.push(`latitude = $${params.length}`);
  }
  if (input.longitude !== undefined) {
    params.push(input.longitude);
    sets.push(`longitude = $${params.length}`);
  }
  if (input.crop_type !== undefined) {
    params.push(input.crop_type);
    sets.push(`crop_type = LOWER($${params.length})`);
  }
  if (input.planting_stage !== undefined) {
    params.push(input.planting_stage);
    sets.push(`planting_stage = $${params.length}`);
  }

  if (sets.length === 0) {
    return findFarmByIdAndUser(farmId, userId);
  }

  sets.push('updated_at = NOW()');
  params.push(farmId, userId);

  const result = await query<FarmRecord>(
    `UPDATE farms
     SET ${sets.join(', ')}
     WHERE id = $${params.length - 1} AND user_id = $${params.length}
     RETURNING ${FARM_COLUMNS}`,
    params,
  );
  return result.rows[0] ?? null;
}

export async function deleteFarmByIdAndUser(farmId: string, userId: string): Promise<boolean> {
  const result = await query(`DELETE FROM farms WHERE id = $1 AND user_id = $2`, [farmId, userId]);
  return (result.rowCount ?? 0) > 0;
}
