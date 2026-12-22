import { withTransaction } from '../db/pool';
import * as expertReviewRepository from '../repositories/expert-review.repository';
import { getSignedImageUrl } from './storage.service';
import type { ExpertReviewSummary } from '../types/scan.types';
import type { AnonymizedWeatherSnapshot, TriageCaseDto, TriageCaseRow } from '../types/triage.types';
import type { WeatherSnapshot } from '../types/weather.types';

function stripCoordinatesFromWeather(weather: WeatherSnapshot): AnonymizedWeatherSnapshot {
  const { latitude: _lat, longitude: _lon, ...anonymized } = weather;
  return anonymized;
}
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.util';
import { toPaginationMeta, type PaginationMeta } from '../validators/common.validator';
import type { ListTriageQuery, SubmitReviewBody } from '../validators/triage.validator';

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

function mapExpertReview(row: TriageCaseRow): ExpertReviewSummary | null {
  if (
    !row.review_id ||
    !row.review_decision ||
    !row.review_verified_diagnosis ||
    !row.review_notes ||
    !row.review_resolved_at
  ) {
    return null;
  }

  return {
    id: row.review_id,
    decision: row.review_decision,
    verified_diagnosis: row.review_verified_diagnosis,
    notes: row.review_notes,
    resolved_at: row.review_resolved_at,
    agronomist_name: row.review_agronomist_name,
  };
}

async function mapTriageCaseToDto(row: TriageCaseRow): Promise<TriageCaseDto> {
  const imageUrl = await getSignedImageUrl(row.image_key);

  return {
    id: row.id,
    image_url: imageUrl,
    cv_label: row.cv_label,
    cv_category: row.cv_category,
    detected_crop: row.detected_crop,
    confidence: Number(row.confidence),
    bounding_boxes_json: row.bounding_boxes_json,
    weather_json: stripCoordinatesFromWeather(row.weather_json),
    farmer_notes: row.farmer_notes,
    needs_expert_escalation: row.needs_expert_escalation,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    farm_context: {
      region: row.region,
      crop_type: row.crop_type,
      planting_stage: row.planting_stage,
    },
    expert_review: mapExpertReview(row),
  };
}

export async function listTriageQueue(
  query: ListTriageQuery,
): Promise<{ data: TriageCaseDto[]; pagination: PaginationMeta }> {
  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await expertReviewRepository.listEscalatedCases({
    status: query.status,
    region: query.region,
    cropType: query.crop_type,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset,
  });

  const data = await Promise.all(rows.map(mapTriageCaseToDto));
  return {
    data,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function getTriageCase(scanId: string): Promise<TriageCaseDto> {
  const row = await expertReviewRepository.findEscalatedCaseById(scanId);
  if (!row) {
    throw new NotFoundError('Escalated case not found', 'NOT_FOUND');
  }
  return mapTriageCaseToDto(row);
}

export async function submitExpertReview(
  scanId: string,
  agronomistId: string,
  body: SubmitReviewBody,
): Promise<TriageCaseDto> {
  let updatedRow: TriageCaseRow;

  try {
    updatedRow = await withTransaction(async (client) => {
      const locked = await expertReviewRepository.lockScanForReview(client, scanId);
      if (!locked) {
        throw new NotFoundError('Scan not found', 'NOT_FOUND');
      }

      if (!locked.needs_expert_escalation) {
        throw new BadRequestError(
          'Scan is not flagged for expert escalation',
          'SCAN_NOT_ESCALATED',
        );
      }

      if (locked.status === 'resolved') {
        throw new ConflictError(
          'Escalated case has already been resolved',
          'CASE_ALREADY_RESOLVED',
        );
      }

      await expertReviewRepository.insertExpertReview(client, {
        scanId,
        agronomistId,
        decision: body.decision,
        verifiedDiagnosis: body.verified_diagnosis,
        notes: body.notes,
      });
      await expertReviewRepository.markScanResolved(client, scanId);

      const updated = await expertReviewRepository.findEscalatedCaseById(scanId, client);
      if (!updated) {
        throw new NotFoundError('Escalated case not found', 'NOT_FOUND');
      }

      return updated;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        'Escalated case has already been resolved',
        'CASE_ALREADY_RESOLVED',
      );
    }
    throw err;
  }

  return mapTriageCaseToDto(updatedRow);
}
