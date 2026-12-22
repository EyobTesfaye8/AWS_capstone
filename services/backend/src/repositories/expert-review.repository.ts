import type { PoolClient } from 'pg';
import { query } from '../db/pool';
import type { ScanStatus } from '../types/scan.types';
import type { ReviewDecision, TriageCaseRow } from '../types/triage.types';
import type { TriageStatusFilter } from '../validators/triage.validator';

// Explicitly omit farmer PII (farm owner name, email, farm_name, user_id, latitude, longitude).
const TRIAGE_CASE_COLUMNS = `
  s.id,
  s.image_key,
  s.cv_label,
  s.cv_category,
  s.detected_crop,
  s.confidence,
  s.bounding_boxes_json,
  s.weather_json,
  s.farmer_notes,
  s.needs_expert_escalation,
  s.status,
  s.created_at,
  s.updated_at,
  f.region,
  f.crop_type,
  f.planting_stage,
  er.id AS review_id,
  er.decision AS review_decision,
  er.verified_diagnosis AS review_verified_diagnosis,
  er.notes AS review_notes,
  er.resolved_at AS review_resolved_at,
  u.name AS review_agronomist_name
`;

const TRIAGE_CASE_JOINS = `
  FROM scans s
  INNER JOIN farms f ON f.id = s.farm_id
  LEFT JOIN expert_reviews er ON er.scan_id = s.id
  LEFT JOIN users u ON u.id = er.agronomist_id
`;

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface ListEscalatedCasesFilters {
  status: TriageStatusFilter;
  region?: string;
  cropType?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export interface LockedScanRow {
  id: string;
  needs_expert_escalation: boolean;
  status: ScanStatus;
}

export interface InsertExpertReviewInput {
  scanId: string;
  agronomistId: string;
  decision: ReviewDecision;
  verifiedDiagnosis: string;
  notes: string;
}

export interface ExpertReviewRow {
  id: string;
  scan_id: string;
  agronomist_id: string | null;
  decision: ReviewDecision;
  verified_diagnosis: string;
  notes: string;
  resolved_at: string;
}

function normalizeTriageCaseRow(row: TriageCaseRow): TriageCaseRow {
  return {
    ...row,
    confidence: Number(row.confidence),
  };
}

export async function listEscalatedCases(
  filters: ListEscalatedCasesFilters,
): Promise<{ rows: TriageCaseRow[]; total: number }> {
  const conditions: string[] = ['s.needs_expert_escalation = TRUE'];
  const params: unknown[] = [];

  if (filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`s.status = $${params.length}`);
  }

  if (filters.region) {
    params.push(filters.region);
    conditions.push(`LOWER(f.region) = LOWER($${params.length})`);
  }

  if (filters.cropType) {
    params.push(filters.cropType);
    conditions.push(`LOWER(f.crop_type) = LOWER($${params.length})`);
  }

  if (filters.from) {
    params.push(filters.from);
    conditions.push(`s.created_at >= $${params.length}::timestamptz`);
  }

  if (filters.to) {
    params.push(filters.to);
    if (DATE_ONLY_REGEX.test(filters.to)) {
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
  const rowsResult = await query<TriageCaseRow>(
    `SELECT ${TRIAGE_CASE_COLUMNS}
     ${TRIAGE_CASE_JOINS}
     ${whereClause}
     ORDER BY s.created_at ASC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return {
    rows: rowsResult.rows.map(normalizeTriageCaseRow),
    total,
  };
}

export async function findEscalatedCaseById(
  scanId: string,
  client?: PoolClient,
): Promise<TriageCaseRow | null> {
  const sql = `SELECT ${TRIAGE_CASE_COLUMNS}
     ${TRIAGE_CASE_JOINS}
     WHERE s.id = $1 AND s.needs_expert_escalation = TRUE
     LIMIT 1`;
  const result = client
    ? await client.query<TriageCaseRow>(sql, [scanId])
    : await query<TriageCaseRow>(sql, [scanId]);

  const row = result.rows[0];
  return row ? normalizeTriageCaseRow(row) : null;
}

export async function lockScanForReview(
  client: PoolClient,
  scanId: string,
): Promise<LockedScanRow | null> {
  const result = await client.query<LockedScanRow>(
    `SELECT id, needs_expert_escalation, status
     FROM scans
     WHERE id = $1
     FOR UPDATE`,
    [scanId],
  );
  return result.rows[0] ?? null;
}

export async function insertExpertReview(
  client: PoolClient,
  input: InsertExpertReviewInput,
): Promise<ExpertReviewRow> {
  const result = await client.query<ExpertReviewRow>(
    `INSERT INTO expert_reviews (
       scan_id,
       agronomist_id,
       decision,
       verified_diagnosis,
       notes,
       resolved_at
     )
     VALUES ($1, $2, $3, $4, $5, NOW())
     RETURNING id, scan_id, agronomist_id, decision, verified_diagnosis, notes, resolved_at`,
    [input.scanId, input.agronomistId, input.decision, input.verifiedDiagnosis, input.notes],
  );
  return result.rows[0];
}

export async function markScanResolved(client: PoolClient, scanId: string): Promise<void> {
  await client.query(
    `UPDATE scans
     SET status = 'resolved', updated_at = NOW()
     WHERE id = $1`,
    [scanId],
  );
}
