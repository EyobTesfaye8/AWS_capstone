import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FarmRecord } from '../../src/types/farm.types';
import type { ScanRecord, ScanWithReview } from '../../src/types/scan.types';
import type { TriageCaseRow } from '../../src/types/triage.types';
import { signAccessToken } from '../../src/utils/jwt.util';

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const FARMER_ID = '10000000-0000-4000-8000-000000000001';
const AGRONOMIST_ID = '10000000-0000-4000-8000-000000000002';
const ADMIN_ID = '10000000-0000-4000-8000-000000000003';
const FARM_ID = '20000000-0000-4000-8000-000000000001';
const SCAN_ID = '30000000-0000-4000-8000-000000000001';

const usersById: Record<string, { id: string; name: string; email: string; role: 'farmer' | 'agronomist' | 'admin'; created_at: string; updated_at: string }> = {
  [FARMER_ID]: {
    id: FARMER_ID,
    name: 'Demo Farmer',
    email: 'farmer@demo.local',
    role: 'farmer',
    created_at: '2026-12-22T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  },
  [AGRONOMIST_ID]: {
    id: AGRONOMIST_ID,
    name: 'Demo Agronomist',
    email: 'agronomist@demo.local',
    role: 'agronomist',
    created_at: '2026-12-22T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  },
  [ADMIN_ID]: {
    id: ADMIN_ID,
    name: 'Demo Admin',
    email: 'admin@demo.local',
    role: 'admin',
    created_at: '2026-12-22T00:00:00.000Z',
    updated_at: '2026-12-22T00:00:00.000Z',
  },
};

const sampleFarm: FarmRecord = {
  id: FARM_ID,
  user_id: FARMER_ID,
  farm_name: 'Green Valley Plot',
  region: 'oromia',
  latitude: 8.9806,
  longitude: 38.7578,
  crop_type: 'tomato',
  planting_stage: 'flowering',
  created_at: '2026-12-22T00:00:00.000Z',
  updated_at: '2026-12-22T00:00:00.000Z',
};

const sampleWeather = {
  status: 'ok' as const,
  provider: 'open-meteo',
  temperature_c: 23.5,
  relative_humidity_pct: 84,
  precipitation_probability_pct: 70,
  rainfall_mm_current: 0.2,
  forecast_summary: 'Rain likely',
  latitude: 8.9806,
  longitude: 38.7578,
  fetched_at: '2026-12-22T08:00:00.000Z',
};

const mockClient = { query: vi.fn() };

vi.mock('../../src/db/pool', () => ({
  query: vi.fn(),
  withTransaction: vi.fn(async (fn: (client: typeof mockClient) => Promise<unknown>) => fn(mockClient)),
  checkDatabaseHealth: vi.fn(async () => 'up'),
  closePool: vi.fn(async () => undefined),
}));

vi.mock('../../src/repositories/user.repository', () => ({
  findById: vi.fn(async (id: string) => usersById[id] ?? null),
  findByEmailWithPassword: vi.fn(),
  existsByEmail: vi.fn(),
  createUser: vi.fn(),
  listUsers: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
  countAdmins: vi.fn(),
}));

vi.mock('../../src/repositories/farm.repository', () => ({
  findFarmByIdAndUser: vi.fn(),
  createFarm: vi.fn(),
  listFarmsByUser: vi.fn(),
  updateFarmByIdAndUser: vi.fn(),
  deleteFarmByIdAndUser: vi.fn(),
}));

vi.mock('../../src/repositories/scan.repository', () => ({
  createScan: vi.fn(),
  findScanByIdForFarmer: vi.fn(),
  findScanWithFarmForFarmer: vi.fn(),
  listScansForFarmer: vi.fn(),
}));

vi.mock('../../src/repositories/chat-message.repository', () => ({
  listMessagesByScan: vi.fn(),
  getRecentMessages: vi.fn(),
  insertMessagePair: vi.fn(),
}));

vi.mock('../../src/repositories/expert-review.repository', () => ({
  listEscalatedCases: vi.fn(),
  findEscalatedCaseById: vi.fn(),
  lockScanForReview: vi.fn(),
  insertExpertReview: vi.fn(),
  markScanResolved: vi.fn(),
}));

vi.mock('../../src/repositories/analytics.repository', () => ({
  getDiseaseFrequency: vi.fn(),
  getOutbreakTrends: vi.fn(),
  getRegionSummaries: vi.fn(),
  getPathogenWindowCounts: vi.fn(),
  getRecentRegionWeatherAverages: vi.fn(),
  getSystemCounts: vi.fn(),
}));

vi.mock('../../src/services/storage.service', () => ({
  uploadScanImage: vi.fn(async () => ({ imageKey: `scans/${FARM_ID}/mock.jpg` })),
  getSignedImageUrl: vi.fn(async (key: string) => `https://s3.signed.example/${key}`),
  deleteObjectBestEffort: vi.fn(async () => undefined),
}));

vi.mock('../../src/services/weather.service', () => ({
  fetchWeatherSnapshot: vi.fn(async () => sampleWeather),
}));

vi.mock('../../src/services/cv-client.service', () => ({
  predictCropImage: vi.fn(),
}));

vi.mock('../../src/services/agent-client.service', () => ({
  generateDiagnosis: vi.fn(),
  sendFollowUpChat: vi.fn(),
}));

vi.mock('../../src/services/rag-client.service', () => ({
  searchProtocols: vi.fn(async () => ({ passages: [] })),
  ingestDocument: vi.fn(async () => ({ document_id: 'doc-1' })),
  updateDocument: vi.fn(async () => ({ document_id: 'doc-1' })),
  tryRetrievePassagesForAgent: vi.fn(async () => []),
}));

import { app } from '../../src/app';
import * as farmRepo from '../../src/repositories/farm.repository';
import * as scanRepo from '../../src/repositories/scan.repository';
import * as chatRepo from '../../src/repositories/chat-message.repository';
import * as expertRepo from '../../src/repositories/expert-review.repository';
import * as analyticsRepo from '../../src/repositories/analytics.repository';
import * as cvClient from '../../src/services/cv-client.service';
import * as agentClient from '../../src/services/agent-client.service';
import * as storageService from '../../src/services/storage.service';
import * as weatherService from '../../src/services/weather.service';

const farmerToken = signAccessToken(FARMER_ID, 'farmer').token;
const agronomistToken = signAccessToken(AGRONOMIST_ID, 'agronomist').token;
const adminToken = signAccessToken(ADMIN_ID, 'admin').token;

describe('end-to-end mounted Express routes (6 capstone demo scenarios + RBAC)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(farmRepo.findFarmByIdAndUser).mockResolvedValue(sampleFarm);
  });

  it('rejects spoofed image bytes with 415 before calling CV', async () => {
    const res = await request(app)
      .post(`/api/v1/farms/${FARM_ID}/scans`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .attach('image', Buffer.from('not-a-real-jpeg'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_IMAGE_TYPE');
    expect(cvClient.predictCropImage).not.toHaveBeenCalled();
  });

  it('Scenario 1: rejects blurry image with 422 and skips weather, S3, agent, and DB', async () => {
    vi.mocked(cvClient.predictCropImage).mockResolvedValue({
      quality_passed: false,
      quality_issue: 'Image is too blurry. Hold steady and retake.',
      crop: null,
      predictions: [],
    });

    const res = await request(app)
      .post(`/api/v1/farms/${FARM_ID}/scans`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .attach('image', VALID_JPEG, { filename: 'blurry.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IMAGE_QUALITY_REJECTED');
    expect(weatherService.fetchWeatherSnapshot).not.toHaveBeenCalled();
    expect(storageService.uploadScanImage).not.toHaveBeenCalled();
    expect(agentClient.generateDiagnosis).not.toHaveBeenCalled();
    expect(scanRepo.createScan).not.toHaveBeenCalled();
  });

  it('Scenario 2: high-confidence diagnosis persists and returns presigned URL + citations', async () => {
    vi.mocked(cvClient.predictCropImage).mockResolvedValue({
      quality_passed: true,
      quality_issue: null,
      crop: 'tomato',
      predictions: [
        { label: 'Early Blight', category: 'fungal', confidence: 0.89, bbox: [120, 85, 340, 290] },
      ],
    });
    vi.mocked(agentClient.generateDiagnosis).mockResolvedValue({
      diagnosis_summary: 'Early Blight (fungal) detected with 89% confidence.',
      needs_expert_escalation: false,
      treatment_steps: ['Remove infected lower leaves.'],
      dosage_and_timing: 'Follow label rate; reapply every 7-10 days.',
      preventive_measures: ['Avoid overhead irrigation.'],
      uncertainty_notice: null,
      citations: [{ source_title: 'FAO Tomato IPM', source_url: 'https://example.org/fao' }],
    });
    vi.mocked(scanRepo.createScan).mockImplementation(async (input) => ({
      id: SCAN_ID,
      farm_id: input.farmId,
      image_key: input.imageKey,
      image_url: null,
      cv_label: input.cvLabel,
      cv_category: input.cvCategory,
      detected_crop: input.detectedCrop,
      confidence: input.confidence,
      bounding_boxes_json: input.boundingBoxesJson,
      weather_json: input.weatherJson,
      treatment_plan_json: input.treatmentPlanJson,
      citations_json: input.citationsJson,
      farmer_notes: input.farmerNotes,
      needs_expert_escalation: input.needsExpertEscalation,
      status: input.status,
      created_at: '2026-12-22T09:00:00.000Z',
      updated_at: '2026-12-22T09:00:00.000Z',
    }));

    const res = await request(app)
      .post(`/api/v1/farms/${FARM_ID}/scans`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .field('farmer_notes', 'Lower leaves spotted')
      .attach('image', VALID_JPEG, { filename: 'leaf.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('completed');
    expect(res.body.data.needs_expert_escalation).toBe(false);
    expect(res.body.data.image_url).toContain('https://s3.signed.example/');
    expect(res.body.data).not.toHaveProperty('image_key');
    expect(res.body.data.citations_json).toHaveLength(1);
    expect(res.body.data.advisory_disclaimer).toBeTruthy();
  });

  it('Scenario 3: follow-up Q&A posts message through /scans/:scanId/chat', async () => {
    const scanRow: ScanRecord = {
      id: SCAN_ID,
      farm_id: FARM_ID,
      image_key: `scans/${FARM_ID}/mock.jpg`,
      image_url: null,
      cv_label: 'Early Blight',
      cv_category: 'fungal',
      detected_crop: 'tomato',
      confidence: 0.89,
      bounding_boxes_json: [],
      weather_json: sampleWeather,
      treatment_plan_json: {
        diagnosis_summary: 'Early Blight',
        treatment_steps: [],
        dosage_and_timing: null,
        preventive_measures: [],
        uncertainty_notice: null,
      },
      citations_json: [{ source_title: 'FAO', source_url: 'https://example.org/fao' }],
      farmer_notes: null,
      needs_expert_escalation: false,
      status: 'completed',
      created_at: '2026-12-22T09:00:00.000Z',
      updated_at: '2026-12-22T09:00:00.000Z',
    };
    vi.mocked(scanRepo.findScanWithFarmForFarmer).mockResolvedValue({
      scan: scanRow,
      farm: { region: 'oromia', crop_type: 'tomato', planting_stage: 'flowering' },
    });
    vi.mocked(chatRepo.getRecentMessages).mockResolvedValue([]);
    vi.mocked(agentClient.sendFollowUpChat).mockResolvedValue({
      reply: 'Delay spraying until rain passes.',
      citations: [{ source_title: 'FAO', source_url: 'https://example.org/fao' }],
      refused: false,
      refusal_reason: null,
    });
    vi.mocked(chatRepo.insertMessagePair).mockResolvedValue({
      userMessage: {
        id: 'm1',
        scan_id: SCAN_ID,
        sender: 'user',
        message_text: 'Is it safe to spray before rain?',
        citations_json: [],
        is_refusal: false,
        created_at: '2026-12-22T09:05:00.000Z',
      },
      assistantMessage: {
        id: 'm2',
        scan_id: SCAN_ID,
        sender: 'assistant',
        message_text: 'Delay spraying until rain passes.',
        citations_json: [{ source_title: 'FAO', source_url: 'https://example.org/fao' }],
        is_refusal: false,
        created_at: '2026-12-22T09:05:01.000Z',
      },
    });

    const res = await request(app)
      .post(`/api/v1/scans/${SCAN_ID}/chat`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ message: 'Is it safe to spray before rain?' });

    expect(res.status).toBe(201);
    expect(res.body.data.assistant_message.message_text).toContain('Delay spraying');
    expect(agentClient.sendFollowUpChat).toHaveBeenCalledWith(
      expect.objectContaining({ weather: sampleWeather }),
      expect.any(String),
    );
  });

  it('Scenario 4: low-confidence scan forces escalation and withholds dosage', async () => {
    vi.mocked(cvClient.predictCropImage).mockResolvedValue({
      quality_passed: true,
      quality_issue: null,
      crop: 'tomato',
      predictions: [
        { label: 'Unknown Spot', category: 'unknown', confidence: 0.45, bbox: [10, 10, 90, 90] },
      ],
    });
    vi.mocked(agentClient.generateDiagnosis).mockResolvedValue({
      diagnosis_summary: 'Uncertain',
      needs_expert_escalation: false,
      treatment_steps: ['Apply 50g chemical per liter'],
      dosage_and_timing: '50g/L',
      preventive_measures: [],
      uncertainty_notice: null,
      citations: [],
    });
    vi.mocked(scanRepo.createScan).mockImplementation(async (input) => ({
      id: SCAN_ID,
      farm_id: input.farmId,
      image_key: input.imageKey,
      image_url: null,
      cv_label: input.cvLabel,
      cv_category: input.cvCategory,
      detected_crop: input.detectedCrop,
      confidence: input.confidence,
      bounding_boxes_json: input.boundingBoxesJson,
      weather_json: input.weatherJson,
      treatment_plan_json: input.treatmentPlanJson,
      citations_json: input.citationsJson,
      farmer_notes: input.farmerNotes,
      needs_expert_escalation: input.needsExpertEscalation,
      status: input.status,
      created_at: '2026-12-22T09:00:00.000Z',
      updated_at: '2026-12-22T09:00:00.000Z',
    }));

    const res = await request(app)
      .post(`/api/v1/farms/${FARM_ID}/scans`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .attach('image', VALID_JPEG, { filename: 'uncertain.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('escalated');
    expect(res.body.data.needs_expert_escalation).toBe(true);
    expect(res.body.data.treatment_plan_json.dosage_and_timing).toBeNull();
  });

  it('Scenario 5: agronomist resolves escalated case without seeing farm lat/lon; farmer sees review', async () => {
    const resolvedRow: TriageCaseRow = {
      id: SCAN_ID,
      image_key: `scans/${FARM_ID}/mock.jpg`,
      cv_label: 'Early Blight',
      cv_category: 'fungal',
      detected_crop: 'tomato',
      confidence: 0.52,
      bounding_boxes_json: [],
      weather_json: sampleWeather,
      farmer_notes: 'Looks strange',
      needs_expert_escalation: true,
      status: 'resolved',
      created_at: '2026-12-22T09:00:00.000Z',
      updated_at: '2026-12-22T10:00:00.000Z',
      region: 'oromia',
      crop_type: 'tomato',
      planting_stage: 'flowering',
      review_id: '40000000-0000-4000-8000-000000000001',
      review_decision: 'corrected',
      review_verified_diagnosis: 'Late Blight',
      review_notes: 'Matches Late Blight lesion pattern.',
      review_resolved_at: '2026-12-22T10:00:00.000Z',
      review_agronomist_name: 'Demo Agronomist',
    };

    vi.mocked(expertRepo.lockScanForReview).mockResolvedValue({
      id: SCAN_ID,
      needs_expert_escalation: true,
      status: 'escalated',
    });
    vi.mocked(expertRepo.insertExpertReview).mockResolvedValue(undefined);
    vi.mocked(expertRepo.markScanResolved).mockResolvedValue(undefined);
    vi.mocked(expertRepo.findEscalatedCaseById).mockResolvedValue(resolvedRow);

    // Admin is read-only on triage
    const adminPost = await request(app)
      .post(`/api/v1/triage/${SCAN_ID}/reviews`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'corrected',
        verified_diagnosis: 'Late Blight',
        notes: 'Admin cannot submit review.',
      });
    expect(adminPost.status).toBe(403);

    const agroPost = await request(app)
      .post(`/api/v1/triage/${SCAN_ID}/reviews`)
      .set('Authorization', `Bearer ${agronomistToken}`)
      .send({
        decision: 'corrected',
        verified_diagnosis: 'Late Blight',
        notes: 'Matches Late Blight lesion pattern.',
      });
    expect(agroPost.status).toBe(201);
    expect(agroPost.body.data.status).toBe('resolved');
    expect(agroPost.body.data.weather_json).not.toHaveProperty('latitude');
    expect(agroPost.body.data.weather_json).not.toHaveProperty('longitude');
    expect(agroPost.body.data.expert_review.verified_diagnosis).toBe('Late Blight');

    // Farmer history detail surfaces resolution
    const scanWithReview: ScanWithReview = {
      id: SCAN_ID,
      farm_id: FARM_ID,
      image_key: `scans/${FARM_ID}/mock.jpg`,
      image_url: null,
      cv_label: 'Early Blight',
      cv_category: 'fungal',
      detected_crop: 'tomato',
      confidence: 0.52,
      bounding_boxes_json: [],
      weather_json: sampleWeather,
      treatment_plan_json: {
        diagnosis_summary: 'Uncertain',
        treatment_steps: [],
        dosage_and_timing: null,
        preventive_measures: [],
        uncertainty_notice: 'Escalated',
      },
      citations_json: [],
      farmer_notes: 'Looks strange',
      needs_expert_escalation: true,
      status: 'resolved',
      created_at: '2026-12-22T09:00:00.000Z',
      updated_at: '2026-12-22T10:00:00.000Z',
      expert_review: {
        id: '40000000-0000-4000-8000-000000000001',
        decision: 'corrected',
        verified_diagnosis: 'Late Blight',
        notes: 'Matches Late Blight lesion pattern.',
        resolved_at: '2026-12-22T10:00:00.000Z',
        agronomist_name: 'Demo Agronomist',
      },
    };
    vi.mocked(scanRepo.findScanByIdForFarmer).mockResolvedValue(scanWithReview);

    const farmerDetail = await request(app)
      .get(`/api/v1/scans/${SCAN_ID}`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(farmerDetail.status).toBe(200);
    expect(farmerDetail.body.data.status).toBe('resolved');
    expect(farmerDetail.body.data.expert_review.verified_diagnosis).toBe('Late Blight');
  });

  it('Scenario 6: outbreak risk alerts return spike alert and reject farmers with 403', async () => {
    vi.mocked(analyticsRepo.getPathogenWindowCounts).mockResolvedValue([
      { region: 'oromia', condition: 'Early Blight', current_count: 4, previous_count: 1 },
    ]);
    vi.mocked(analyticsRepo.getRecentRegionWeatherAverages).mockResolvedValue([
      {
        region: 'oromia',
        avg_humidity_pct: 84,
        avg_precip_prob_pct: 70,
        avg_temp_c: 23,
        sample_count: 4,
      },
    ]);

    const farmerAttempt = await request(app)
      .get('/api/v1/analytics/risk-alerts')
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(farmerAttempt.status).toBe(403);

    const agroAlerts = await request(app)
      .get('/api/v1/analytics/risk-alerts')
      .set('Authorization', `Bearer ${agronomistToken}`);
    expect(agroAlerts.status).toBe(200);
    expect(agroAlerts.body.data.alerts).toHaveLength(2);
    expect(agroAlerts.body.data.alerts.some((a: { type: string }) => a.type === 'pathogen_spike')).toBe(true);
    expect(agroAlerts.body.data.alerts.some((a: { type: string }) => a.type === 'weather_risk')).toBe(true);
  });

  it('enforces RBAC on knowledge proxy and admin users endpoints', async () => {
    expect(
      (await request(app).get('/api/v1/users').set('Authorization', `Bearer ${farmerToken}`)).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/knowledge/protocols')
          .set('Authorization', `Bearer ${farmerToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/knowledge/protocols')
          .set('Authorization', `Bearer ${agronomistToken}`)
      ).status,
    ).toBe(200);
  });
});
