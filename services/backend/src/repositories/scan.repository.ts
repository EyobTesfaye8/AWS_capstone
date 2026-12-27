import { query } from '../db/pool';
import type { PlantingStage } from '../types/farm.types';
import type {
  Citation,
  CvCategory,
  CvPrediction,
  ExpertReviewSummary,
  ScanRecord,
  ScanStatus,
  ScanWithReview,
  TreatmentPlan,
} from '../types/scan.types';
import type { WeatherSnapshot } from '../types/weather.types';

const SCAN_COLUMNS = `
  id,
  farm_id,
  image_key,
  image_url,
  cv_label,
  cv_category,
  detected_crop,
  confidence,
  bounding_boxes_json,
  weather_json,
  treatment_plan_json,
  citations_json,
  farmer_notes,
  needs_expert_escalation,
  status,
  created_at,
  updated_at
`;

const SCAN_COLUMNS_ALIASED = `
  s.id,
  s.farm_id,
  s.image_key,
  s.image_url,
  s.cv_label,
  s.cv_category,
  s.detected_crop,
  s.confidence,
  s.bounding_boxes_json,
  s.weather_json,
  s.treatment_plan_json,
  s.citations_json,
  s.farmer_notes,
  s.needs_expert_escalation,
  s.status,
  s.created_at,
  s.updated_at
`;

const REVIEW_COLUMNS_ALIASED = `
  er.id AS review_id,
  er.decision AS review_decision,
  er.verified_diagnosis AS review_verified_diagnosis,
  er.notes AS review_notes,
  er.resolved_at AS review_resolved_at,
  u.name AS review_agronomist_name
`;

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

interface ScanRow {
  id: string;
  farm_id: string;
  image_key: string;
  image_url: string | null;
  cv_label: string;
  cv_category: CvCategory;
  detected_crop: string | null;
  confidence: string | number;
  bounding_boxes_json: CvPrediction[];
  weather_json: WeatherSnapshot;
  treatment_plan_json: TreatmentPlan;
  citations_json: Citation[];
  farmer_notes: string | null;
  needs_expert_escalation: boolean;
  status: ScanStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ScanWithReviewRow extends ScanRow {
  review_id: string | null;
  review_decision: 'confirmed' | 'corrected' | null;
  review_verified_diagnosis: string | null;
  review_notes: string | null;
  review_resolved_at: Date | string | null;
  review_agronomist_name: string | null;
}

interface ScanWithFarmRow extends ScanRow {
  farm_region: string;
  farm_crop_type: string;
  farm_planting_stage: PlantingStage | null;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapScanRow(row: ScanRow): ScanRecord {
  return {
    id: row.id,
    farm_id: row.farm_id,
    image_key: row.image_key,
    image_url: row.image_url,
    cv_label: row.cv_label,
    cv_category: row.cv_category,
    detected_crop: row.detected_crop,
    confidence: Number(row.confidence),
    bounding_boxes_json: row.bounding_boxes_json,
    weather_json: row.weather_json,
    treatment_plan_json: row.treatment_plan_json,
    citations_json: row.citations_json,
    farmer_notes: row.farmer_notes,
    needs_expert_escalation: row.needs_expert_escalation,
    status: row.status,
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

function mapScanWithReviewRow(row: ScanWithReviewRow): ScanWithReview {
  const expert_review: ExpertReviewSummary | null = row.review_id
    ? {
        id: row.review_id,
        decision: row.review_decision!,
        verified_diagnosis: row.review_verified_diagnosis!,
        notes: row.review_notes!,
        resolved_at: toIsoString(row.review_resolved_at!),
        agronomist_name: row.review_agronomist_name ?? null,
      }
    : null;

  return {
    ...mapScanRow(row),
    expert_review,
  };
}

export interface CreateScanInput {
  id?: string;
  farmId: string;
  imageKey: string;
  imageUrl?: string | null;
  cvLabel: string;
  cvCategory: CvCategory;
  detectedCrop: string | null;
  confidence: number;
  boundingBoxesJson: CvPrediction[];
  weatherJson: WeatherSnapshot;
  treatmentPlanJson: TreatmentPlan;
  citationsJson: Citation[];
  farmerNotes: string | null;
  needsExpertEscalation: boolean;
  status: ScanStatus;
}

export interface ListScansForFarmerFilters {
  userId: string;
  farmId?: string;
  status?: ScanStatus;
  needsExpertEscalation?: boolean;
  cropType?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export interface ScanWithFarmContext {
  scan: ScanRecord;
  farm: {
    region: string;
    crop_type: string;
    planting_stage: string | null;
  };
}

export async function createScan(input: CreateScanInput): Promise<ScanRecord> {
  const columns = input.id ? `id,\n       ` : '';
  const idPlaceholder = input.id ? `$1, ` : '';
  const baseIdx = input.id ? 2 : 1;
  const placeholders = Array.from({ length: 14 }, (_, i) => `$${baseIdx + i}`);
  const values: unknown[] = [
    ...(input.id ? [input.id] : []),
    input.farmId,
    input.imageKey,
    input.imageUrl ?? null,
    input.cvLabel,
    input.cvCategory,
    input.detectedCrop,
    input.confidence,
    JSON.stringify(input.boundingBoxesJson),
    JSON.stringify(input.weatherJson),
    JSON.stringify(input.treatmentPlanJson),
    JSON.stringify(input.citationsJson),
    input.farmerNotes,
    input.needsExpertEscalation,
    input.status,
  ];

  const result = await query<ScanRow>(
    `INSERT INTO scans (
       ${columns}farm_id,
       image_key,
       image_url,
       cv_label,
       cv_category,
       detected_crop,
       confidence,
       bounding_boxes_json,
       weather_json,
       treatment_plan_json,
       citations_json,
       farmer_notes,
       needs_expert_escalation,
       status
     )
     VALUES (${idPlaceholder}${placeholders[0]}, ${placeholders[1]}, ${placeholders[2]}, ${placeholders[3]}, ${placeholders[4]}, ${placeholders[5]}, ${placeholders[6]}, ${placeholders[7]}::jsonb, ${placeholders[8]}::jsonb, ${placeholders[9]}::jsonb, ${placeholders[10]}::jsonb, ${placeholders[11]}, ${placeholders[12]}, ${placeholders[13]})
     RETURNING ${SCAN_COLUMNS}`,
    values,
  );
  return mapScanRow(result.rows[0]);
}

export async function findScanByIdForFarmer(
  scanId: string,
  userId: string,
): Promise<ScanWithReview | null> {
  const result = await query<ScanWithReviewRow>(
    `SELECT ${SCAN_COLUMNS_ALIASED}, ${REVIEW_COLUMNS_ALIASED}
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     LEFT JOIN expert_reviews er ON er.scan_id = s.id
     LEFT JOIN users u ON u.id = er.agronomist_id
     WHERE s.id = $1 AND f.user_id = $2
     LIMIT 1`,
    [scanId, userId],
  );
  const row = result.rows[0];
  return row ? mapScanWithReviewRow(row) : null;
}

export async function findScanWithFarmForFarmer(
  scanId: string,
  userId: string,
): Promise<ScanWithFarmContext | null> {
  const result = await query<ScanWithFarmRow>(
    `SELECT
       ${SCAN_COLUMNS_ALIASED},
       f.region AS farm_region,
       f.crop_type AS farm_crop_type,
       f.planting_stage AS farm_planting_stage
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     WHERE s.id = $1 AND f.user_id = $2
     LIMIT 1`,
    [scanId, userId],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    scan: mapScanRow(row),
    farm: {
      region: row.farm_region,
      crop_type: row.farm_crop_type,
      planting_stage: row.farm_planting_stage,
    },
  };
}

export async function listScansForFarmer(
  filters: ListScansForFarmerFilters,
): Promise<{ rows: ScanWithReview[]; total: number }> {
  const conditions: string[] = ['f.user_id = $1'];
  const params: unknown[] = [filters.userId];

  if (filters.farmId !== undefined) {
    params.push(filters.farmId);
    conditions.push(`s.farm_id = $${params.length}`);
  }

  if (filters.status !== undefined) {
    params.push(filters.status);
    conditions.push(`s.status = $${params.length}`);
  }

  if (filters.needsExpertEscalation !== undefined) {
    params.push(filters.needsExpertEscalation);
    conditions.push(`s.needs_expert_escalation = $${params.length}`);
  }

  if (filters.cropType !== undefined) {
    params.push(filters.cropType);
    conditions.push(`LOWER(COALESCE(s.detected_crop, f.crop_type)) = LOWER($${params.length})`);
  }

  if (filters.from !== undefined) {
    params.push(filters.from);
    conditions.push(`s.created_at >= $${params.length}::timestamptz`);
  }

  if (filters.to !== undefined) {
    params.push(filters.to);
    if (ISO_DATE_ONLY_REGEX.test(filters.to)) {
      conditions.push(`s.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    } else {
      conditions.push(`s.created_at <= $${params.length}::timestamptz`);
    }
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await query<{ total: string }>(
    `SELECT COUNT(*)::text AS total
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     ${whereClause}`,
    params,
  );
  const total = Number(countResult.rows[0]?.total ?? 0);

  const dataParams = [...params, filters.limit, filters.offset];
  const rowsResult = await query<ScanWithReviewRow>(
    `SELECT ${SCAN_COLUMNS_ALIASED}, ${REVIEW_COLUMNS_ALIASED}
     FROM scans s
     INNER JOIN farms f ON f.id = s.farm_id
     LEFT JOIN expert_reviews er ON er.scan_id = s.id
     LEFT JOIN users u ON u.id = er.agronomist_id
     ${whereClause}
     ORDER BY s.created_at DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return {
    rows: rowsResult.rows.map(mapScanWithReviewRow),
    total,
  };
}
