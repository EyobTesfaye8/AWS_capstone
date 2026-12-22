import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  AppError,
} from '../../src/utils/errors.util';
import { signAccessToken } from '../../src/utils/jwt.util';
import type { TriageCaseRow } from '../../src/types/triage.types';

const mockQuery = vi.fn();
const mockClientQuery = vi.fn();
const mockClient = { query: mockClientQuery };
const mockWithTransaction = vi.fn(async (fn: (client: typeof mockClient) => Promise<unknown>) =>
  fn(mockClient),
);
const mockGetSignedImageUrl = vi.fn<(imageKey: string) => Promise<string | null>>();

vi.mock('../../src/db/pool', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  withTransaction: (fn: (client: typeof mockClient) => Promise<unknown>) => mockWithTransaction(fn),
}));

vi.mock('../../src/services/storage.service', () => ({
  getSignedImageUrl: (imageKey: string) => mockGetSignedImageUrl(imageKey),
}));

import * as expertReviewRepository from '../../src/repositories/expert-review.repository';
import * as triageService from '../../src/services/triage.service';
import triageRouter from '../../src/routes/triage.routes';
import {
  listTriageQuerySchema,
  submitReviewBodySchema,
  triageScanIdParamSchema,
} from '../../src/validators/triage.validator';

const SCAN_ID = '11111111-1111-4111-8111-111111111111';
const AGRONOMIST_ID = '22222222-2222-4222-8222-222222222222';
const REVIEW_ID = '33333333-3333-4333-8333-333333333333';

function makeTriageRow(overrides: Partial<TriageCaseRow> = {}): TriageCaseRow {
  return {
    id: SCAN_ID,
    image_key: 'scans/2026/sample.jpg',
    cv_label: 'tomato_late_blight',
    cv_category: 'fungal',
    detected_crop: 'tomato',
    confidence: 0.4215,
    bounding_boxes_json: [
      {
        label: 'tomato_late_blight',
        category: 'fungal',
        confidence: 0.4215,
        bbox: [0.1, 0.2, 0.5, 0.6],
      },
    ],
    weather_json: {
      status: 'ok',
      provider: 'open-meteo',
      temperature_c: 19.4,
      relative_humidity_pct: 82,
      precipitation_probability_pct: 60,
      rainfall_mm_current: 1.2,
      forecast_summary: 'Cool and humid',
      latitude: 9.03,
      longitude: 38.74,
      fetched_at: '2026-12-22T10:00:00.000Z',
    },
    farmer_notes: 'Lower leaves show dark lesions.',
    needs_expert_escalation: true,
    status: 'escalated',
    created_at: '2026-12-22T09:00:00.000Z',
    updated_at: '2026-12-22T09:00:00.000Z',
    region: 'oromia',
    crop_type: 'tomato',
    planting_stage: 'flowering',
    review_id: null,
    review_decision: null,
    review_verified_diagnosis: null,
    review_notes: null,
    review_resolved_at: null,
    review_agronomist_name: null,
    ...overrides,
  };
}

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/triage', triageRouter);
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } });
  });
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSignedImageUrl.mockResolvedValue('https://signed.example.com/sample.jpg');
});

describe('triage validators', () => {
  it('validates scanId UUID param', () => {
    expect(triageScanIdParamSchema.parse({ scanId: SCAN_ID })).toEqual({ scanId: SCAN_ID });
    expect(() => triageScanIdParamSchema.parse({ scanId: 'not-a-uuid' })).toThrow();
  });

  it('defaults status to escalated and trims/lowercases filters', () => {
    const parsed = listTriageQuerySchema.parse({
      region: '  Oromia ',
      crop_type: '  Maize ',
      from: '2026-12-01',
      to: '2026-12-22',
    });
    expect(parsed.status).toBe('escalated');
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
    expect(parsed.region).toBe('oromia');
    expect(parsed.crop_type).toBe('maize');
  });

  it('rejects unknown fields and short notes in review body', () => {
    expect(() =>
      submitReviewBodySchema.parse({
        decision: 'confirmed',
        verified_diagnosis: 'Late Blight',
        notes: 'Apply recommended fungicide after checking drainage.',
        extra: 'nope',
      }),
    ).toThrow();

    expect(() =>
      submitReviewBodySchema.parse({
        decision: 'corrected',
        verified_diagnosis: 'Early Blight',
        notes: 'bad',
      }),
    ).toThrow();
  });
});

describe('expert-review repository', () => {
  it('queries escalated cases oldest-first without selecting farmer PII and coerces confidence', async () => {
    const rawRow = {
      ...makeTriageRow(),
      confidence: '0.4215' as unknown as number,
    };
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({ rows: [rawRow] });

    const result = await expertReviewRepository.listEscalatedCases({
      status: 'escalated',
      region: 'oromia',
      cropType: 'tomato',
      from: '2026-12-01',
      to: '2026-12-22',
      limit: 10,
      offset: 0,
    });

    const countSql = String(mockQuery.mock.calls[0]?.[0]);
    const dataSql = String(mockQuery.mock.calls[1]?.[0]);
    const dataParams = mockQuery.mock.calls[1]?.[1] as unknown[];

    expect(countSql).toContain('s.needs_expert_escalation = TRUE');
    expect(dataSql).toContain('s.needs_expert_escalation = TRUE');
    expect(dataSql).toContain('ORDER BY s.created_at ASC');
    expect(dataSql).toContain('LEFT JOIN expert_reviews er ON er.scan_id = s.id');
    expect(dataSql).toContain('LEFT JOIN users u ON u.id = er.agronomist_id');
    expect(dataSql).toContain('u.name AS review_agronomist_name');
    expect(dataSql).toContain("($5::date + INTERVAL '1 day')");

    // Verify no farmer PII columns are ever selected.
    expect(dataSql).not.toMatch(/\bf\.user_id\b/);
    expect(dataSql).not.toMatch(/\bf\.farm_name\b/);
    expect(dataSql).not.toMatch(/\blatitude\b/);
    expect(dataSql).not.toMatch(/\blongitude\b/);
    expect(dataSql).not.toMatch(/\bemail\b/);

    expect(dataParams).toEqual(['escalated', 'oromia', 'tomato', '2026-12-01', '2026-12-22', 10, 0]);
    expect(result.total).toBe(1);
    expect(result.rows[0]?.confidence).toBe(0.4215);
    expect(typeof result.rows[0]?.confidence).toBe('number');
  });

  it('omits status filter when status is all', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '0' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expertReviewRepository.listEscalatedCases({
      status: 'all',
      limit: 20,
      offset: 0,
    });

    const dataSql = String(mockQuery.mock.calls[1]?.[0]);
    expect(dataSql).toContain('s.needs_expert_escalation = TRUE');
    expect(dataSql).not.toContain('s.status =');
  });
});

describe('triage service', () => {
  it('maps triage queue rows into anonymized DTOs with presigned image URLs and omits PII', async () => {
    const leakedRow = {
      ...makeTriageRow({
        confidence: '0.5123' as unknown as number,
      }),
      // Simulate unexpected extra columns to prove mapper strips them too.
      email: 'farmer@example.com',
      farmer_name: 'Jane Farmer',
      farm_name: 'North Plot',
      user_id: '99999999-9999-4999-8999-999999999999',
      latitude: 9.03,
      longitude: 38.74,
    };

    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({ rows: [leakedRow] });

    const result = await triageService.listTriageQueue({
      page: 1,
      limit: 20,
      status: 'escalated',
    });

    expect(mockGetSignedImageUrl).toHaveBeenCalledWith('scans/2026/sample.jpg');
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 1, total_pages: 1 });

    const dto = result.data[0]!;
    expect(dto.image_url).toBe('https://signed.example.com/sample.jpg');
    expect(dto.confidence).toBe(0.5123);
    expect(dto.farm_context).toEqual({
      region: 'oromia',
      crop_type: 'tomato',
      planting_stage: 'flowering',
    });
    expect(dto.expert_review).toBeNull();

    const dtoKeys = Object.keys(dto);
    expect(dtoKeys).not.toContain('image_key');
    expect(dtoKeys).not.toContain('email');
    expect(dtoKeys).not.toContain('farmer_name');
    expect(dtoKeys).not.toContain('farm_name');
    expect(dtoKeys).not.toContain('user_id');
    expect(dtoKeys).not.toContain('latitude');
    expect(dtoKeys).not.toContain('longitude');
  });

  it('throws 404 when getTriageCase cannot find an escalated scan', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    await expect(triageService.getTriageCase(SCAN_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
    await expect(
      (async () => {
        mockQuery.mockResolvedValueOnce({ rows: [] });
        return triageService.getTriageCase(SCAN_ID);
      })(),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('throws 404 when submitExpertReview locks a missing scan', async () => {
    mockClientQuery.mockResolvedValueOnce({ rows: [] });

    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'confirmed',
        verified_diagnosis: 'Late Blight',
        notes: 'Confirmed classic lesion halo.',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(mockClientQuery).toHaveBeenCalledTimes(1);
    expect(String(mockClientQuery.mock.calls[0]?.[0])).toContain('FOR UPDATE');
  });

  it('throws 400 SCAN_NOT_ESCALATED when scan is not flagged for escalation', async () => {
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ id: SCAN_ID, needs_expert_escalation: false, status: 'completed' }],
    });

    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'confirmed',
        verified_diagnosis: 'Healthy leaf',
        notes: 'No escalation flag set on scan.',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'SCAN_NOT_ESCALATED',
    });
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ id: SCAN_ID, needs_expert_escalation: false, status: 'completed' }],
    });
    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'confirmed',
        verified_diagnosis: 'Healthy leaf',
        notes: 'No escalation flag set on scan.',
      }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('throws 409 CASE_ALREADY_RESOLVED when scan status is already resolved', async () => {
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ id: SCAN_ID, needs_expert_escalation: true, status: 'resolved' }],
    });

    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'corrected',
        verified_diagnosis: 'Septoria Leaf Spot',
        notes: 'Already resolved by another agronomist.',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CASE_ALREADY_RESOLVED',
    });
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ id: SCAN_ID, needs_expert_escalation: true, status: 'resolved' }],
    });
    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'corrected',
        verified_diagnosis: 'Septoria Leaf Spot',
        notes: 'Already resolved by another agronomist.',
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('maps PostgreSQL unique violation 23505 to 409 CASE_ALREADY_RESOLVED', async () => {
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ id: SCAN_ID, needs_expert_escalation: true, status: 'escalated' }],
      })
      .mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));

    await expect(
      triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
        decision: 'confirmed',
        verified_diagnosis: 'Late Blight',
        notes: 'Concurrent review submission test.',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CASE_ALREADY_RESOLVED',
    });
  });

  it('resolves escalated case transactionally and returns updated DTO with review', async () => {
    const resolvedAt = '2026-12-22T12:00:00.000Z';
    const updatedRow = makeTriageRow({
      status: 'resolved',
      updated_at: resolvedAt,
      review_id: REVIEW_ID,
      review_decision: 'corrected',
      review_verified_diagnosis: 'Early Blight (Alternaria solani)',
      review_notes: 'Concentric rings indicate early blight rather than late blight.',
      review_resolved_at: resolvedAt,
      review_agronomist_name: 'Dr. Dawit Agronomist',
    });

    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ id: SCAN_ID, needs_expert_escalation: true, status: 'escalated' }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: REVIEW_ID,
            scan_id: SCAN_ID,
            agronomist_id: AGRONOMIST_ID,
            decision: 'corrected',
            verified_diagnosis: 'Early Blight (Alternaria solani)',
            notes: 'Concentric rings indicate early blight rather than late blight.',
            resolved_at: resolvedAt,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [updatedRow] });

    const dto = await triageService.submitExpertReview(SCAN_ID, AGRONOMIST_ID, {
      decision: 'corrected',
      verified_diagnosis: 'Early Blight (Alternaria solani)',
      notes: 'Concentric rings indicate early blight rather than late blight.',
    });

    expect(mockWithTransaction).toHaveBeenCalledTimes(1);
    expect(mockClientQuery).toHaveBeenCalledTimes(4);
    expect(String(mockClientQuery.mock.calls[0]?.[0])).toContain('FOR UPDATE');
    expect(String(mockClientQuery.mock.calls[1]?.[0])).toContain('INSERT INTO expert_reviews');
    expect(String(mockClientQuery.mock.calls[2]?.[0])).toContain("SET status = 'resolved'");
    expect(String(mockClientQuery.mock.calls[3]?.[0])).toContain(
      'WHERE s.id = $1 AND s.needs_expert_escalation = TRUE',
    );
    expect(mockQuery).not.toHaveBeenCalled();

    expect(dto.status).toBe('resolved');
    expect(dto.image_url).toBe('https://signed.example.com/sample.jpg');
    expect(dto.expert_review).toEqual({
      id: REVIEW_ID,
      decision: 'corrected',
      verified_diagnosis: 'Early Blight (Alternaria solani)',
      notes: 'Concentric rings indicate early blight rather than late blight.',
      resolved_at: resolvedAt,
      agronomist_name: 'Dr. Dawit Agronomist',
    });
  });
});

describe('triage routes RBAC', () => {
  it('allows admin to read triage cases but forbids admin from submitting reviews', async () => {
    const app = buildTestApp();
    const adminId = '44444444-4444-4444-8444-444444444444';
    const { token } = signAccessToken(adminId, 'admin');

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: adminId,
            name: 'Admin User',
            email: 'admin@example.com',
            role: 'admin',
            created_at: '2026-12-01T00:00:00.000Z',
            updated_at: '2026-12-01T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ total: '0' }] })
      .mockResolvedValueOnce({ rows: [] });

    const listRes = await request(app)
      .get('/api/v1/triage')
      .set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);

    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: adminId,
          name: 'Admin User',
          email: 'admin@example.com',
          role: 'admin',
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      ],
    });

    const postRes = await request(app)
      .post(`/api/v1/triage/${SCAN_ID}/reviews`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        decision: 'confirmed',
        verified_diagnosis: 'Late Blight',
        notes: 'Admin should not be able to submit reviews.',
      });
    expect(postRes.status).toBe(403);
  });

  it('returns 201 when an agronomist submits a valid review', async () => {
    const app = buildTestApp();
    const { token } = signAccessToken(AGRONOMIST_ID, 'agronomist');
    const resolvedAt = '2026-12-22T12:00:00.000Z';

    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: AGRONOMIST_ID,
          name: 'Dr. Dawit',
          email: 'dawit@example.com',
          role: 'agronomist',
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      ],
    });

    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ id: SCAN_ID, needs_expert_escalation: true, status: 'escalated' }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: REVIEW_ID,
            scan_id: SCAN_ID,
            agronomist_id: AGRONOMIST_ID,
            decision: 'confirmed',
            verified_diagnosis: 'Late Blight',
            notes: 'Confirmed late blight lesions.',
            resolved_at: resolvedAt,
          },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          makeTriageRow({
            status: 'resolved',
            updated_at: resolvedAt,
            review_id: REVIEW_ID,
            review_decision: 'confirmed',
            review_verified_diagnosis: 'Late Blight',
            review_notes: 'Confirmed late blight lesions.',
            review_resolved_at: resolvedAt,
            review_agronomist_name: 'Dr. Dawit',
          }),
        ],
      });

    const res = await request(app)
      .post(`/api/v1/triage/${SCAN_ID}/reviews`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        decision: 'confirmed',
        verified_diagnosis: 'Late Blight',
        notes: 'Confirmed late blight lesions.',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('resolved');
    expect(res.body.data.expert_review.id).toBe(REVIEW_ID);
  });
});
