import type { PoolClient } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADVISORY_DISCLAIMER,
  type AgentDiagnosisResponse,
  type ChatMessageRecord,
  type CvServiceResponse,
  type ScanRecord,
} from '../../src/types/scan.types';
import type { FarmRecord } from '../../src/types/farm.types';
import type { WeatherSnapshot } from '../../src/types/weather.types';
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
  UnprocessableEntityError,
} from '../../src/utils/errors.util';
import { listChatQuerySchema, sendChatBodySchema } from '../../src/validators/chat.validator';
import { listScansQuerySchema } from '../../src/validators/scan.validator';

vi.mock('../../src/db/pool', () => ({
  query: vi.fn(),
  withTransaction: vi.fn(),
}));
vi.mock('../../src/repositories/scan.repository');
vi.mock('../../src/repositories/chat-message.repository');
vi.mock('../../src/services/farm.service');
vi.mock('../../src/services/storage.service', () => ({
  uploadScanImage: vi.fn(),
  getSignedImageUrl: vi.fn(),
  deleteObjectBestEffort: vi.fn(),
}));
vi.mock('../../src/services/weather.service', () => ({
  fetchWeatherSnapshot: vi.fn(),
}));
vi.mock('../../src/services/cv-client.service', () => ({
  predictCropImage: vi.fn(),
}));
vi.mock('../../src/services/agent-client.service', () => ({
  generateDiagnosis: vi.fn(),
  sendFollowUpChat: vi.fn(),
}));
vi.mock('../../src/services/rag-client.service', () => ({
  tryRetrievePassagesForAgent: vi.fn(async () => []),
}));

import * as pool from '../../src/db/pool';
import * as scanRepository from '../../src/repositories/scan.repository';
import * as chatMessageRepository from '../../src/repositories/chat-message.repository';
import * as farmService from '../../src/services/farm.service';
import * as storageService from '../../src/services/storage.service';
import * as weatherService from '../../src/services/weather.service';
import * as cvClient from '../../src/services/cv-client.service';
import * as agentClient from '../../src/services/agent-client.service';
import { applySafetyGate, createScan } from '../../src/services/scan.service';
import { sendScanMessage } from '../../src/services/chat.service';

const mockedWithTransaction = vi.mocked(pool.withTransaction);
const mockedScanRepo = vi.mocked(scanRepository);
const mockedChatRepo = vi.mocked(chatMessageRepository);
const mockedFarmService = vi.mocked(farmService);
const mockedStorage = vi.mocked(storageService);
const mockedWeather = vi.mocked(weatherService);
const mockedCvClient = vi.mocked(cvClient);
const mockedAgentClient = vi.mocked(agentClient);

const USER_ID = '10000000-0000-4000-8000-000000000001';
const FARM_ID = '20000000-0000-4000-8000-000000000001';
const SCAN_ID = '30000000-0000-4000-8000-000000000001';

const sampleFarm: FarmRecord = {
  id: FARM_ID,
  user_id: USER_ID,
  farm_name: 'Plot A',
  region: 'oromia',
  latitude: 8.98,
  longitude: 38.75,
  crop_type: 'tomato',
  planting_stage: 'flowering',
  created_at: '2026-12-22T00:00:00.000Z',
  updated_at: '2026-12-22T00:00:00.000Z',
};

const sampleWeather: WeatherSnapshot = {
  status: 'ok',
  provider: 'open-meteo',
  temperature_c: 22.5,
  relative_humidity_pct: 78,
  precipitation_probability_pct: 40,
  rainfall_mm_current: 0,
  forecast_summary: 'Partly cloudy',
  latitude: 8.98,
  longitude: 38.75,
  fetched_at: '2026-12-22T12:00:00.000Z',
};

const sampleCitation = {
  source_title: 'FAO Tomato Late Blight Guide',
  source_url: 'https://example.org/fao-late-blight',
};

const sampleFile: Express.Multer.File = {
  fieldname: 'image',
  originalname: 'leaf.jpg',
  encoding: '7bit',
  mimetype: 'image/jpeg',
  size: 16,
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  stream: undefined as unknown as Express.Multer.File['stream'],
  destination: '',
  filename: '',
  path: '',
};

const sampleCvFungalHigh: CvServiceResponse = {
  quality_passed: true,
  quality_issue: null,
  crop: 'tomato',
  predictions: [
    {
      label: 'Late Blight',
      category: 'fungal',
      confidence: 0.88,
      bbox: [10, 20, 100, 120],
    },
    {
      label: 'Early Blight',
      category: 'fungal',
      confidence: 0.42,
      bbox: [5, 5, 40, 40],
    },
  ],
};

const sampleAgentResponse: AgentDiagnosisResponse = {
  diagnosis_summary: 'Likely tomato late blight.',
  needs_expert_escalation: false,
  treatment_steps: [
    'Remove heavily infected leaves carefully.',
    'Apply 2.5 ml per liter copper fungicide spray.',
  ],
  dosage_and_timing: '2.5 ml/L every 7 days in dry weather.',
  preventive_measures: ['Improve canopy airflow'],
  uncertainty_notice: null,
  citations: [sampleCitation],
};

const sampleScanRecord: ScanRecord = {
  id: SCAN_ID,
  farm_id: FARM_ID,
  image_key: `scans/${FARM_ID}/test.jpg`,
  image_url: null,
  cv_label: 'Late Blight',
  cv_category: 'fungal',
  detected_crop: 'tomato',
  confidence: 0.88,
  bounding_boxes_json: sampleCvFungalHigh.predictions,
  weather_json: sampleWeather,
  treatment_plan_json: {
    diagnosis_summary: sampleAgentResponse.diagnosis_summary,
    treatment_steps: sampleAgentResponse.treatment_steps,
    dosage_and_timing: sampleAgentResponse.dosage_and_timing,
    preventive_measures: sampleAgentResponse.preventive_measures,
    uncertainty_notice: null,
  },
  citations_json: [sampleCitation],
  farmer_notes: 'Lower leaves affected',
  needs_expert_escalation: false,
  status: 'completed',
  created_at: '2026-12-22T12:00:00.000Z',
  updated_at: '2026-12-22T12:00:00.000Z',
};

describe('scan & chat validators', () => {
  it('coerces needs_expert_escalation string to boolean', () => {
    const parsedTrue = listScansQuerySchema.parse({ needs_expert_escalation: 'true' });
    const parsedFalse = listScansQuerySchema.parse({ needs_expert_escalation: 'false' });
    expect(parsedTrue.needs_expert_escalation).toBe(true);
    expect(parsedFalse.needs_expert_escalation).toBe(false);
  });

  it('rejects empty messages and unexpected fields on chat body', () => {
    expect(sendChatBodySchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(sendChatBodySchema.safeParse({ message: 'Hello', role: 'admin' }).success).toBe(false);
    expect(listChatQuerySchema.parse({}).limit).toBe(50);
  });
});

describe('applySafetyGate', () => {
  it('marks high-confidence fungal prediction with citations as completed', () => {
    const result = applySafetyGate(sampleCvFungalHigh, sampleAgentResponse, 0.7);
    expect(result.topPrediction.label).toBe('Late Blight');
    expect(result.needsEscalation).toBe(false);
    expect(result.overridden).toBe(false);
    expect(result.status).toBe('completed');
    expect(result.treatmentPlan.dosage_and_timing).toBe(sampleAgentResponse.dosage_and_timing);
    expect(result.citations).toEqual([sampleCitation]);
  });

  it('forces escalation and withholds dosage when confidence < 0.70 even if agent says false', () => {
    const lowConfCv: CvServiceResponse = {
      ...sampleCvFungalHigh,
      predictions: [
        {
          label: 'Late Blight',
          category: 'fungal',
          confidence: 0.65,
          bbox: [10, 20, 100, 120],
        },
      ],
    };

    const result = applySafetyGate(lowConfCv, sampleAgentResponse, 0.7);
    expect(result.needsEscalation).toBe(true);
    expect(result.overridden).toBe(true);
    expect(result.status).toBe('escalated');
    expect(result.treatmentPlan.dosage_and_timing).toBeNull();
    expect(result.treatmentPlan.withheld_reason).toBe(
      'Confidence below threshold or missing verified citations; dosage withheld for safety.',
    );
    expect(result.treatmentPlan.uncertainty_notice).toBeTruthy();
    expect(result.treatmentPlan.treatment_steps).toEqual([
      'Remove heavily infected leaves carefully.',
    ]);
  });

  it('forces escalation on fungal prediction when citations are missing', () => {
    const noCitationAgent: AgentDiagnosisResponse = {
      ...sampleAgentResponse,
      citations: [],
    };

    const result = applySafetyGate(sampleCvFungalHigh, noCitationAgent, 0.7);
    expect(result.needsEscalation).toBe(true);
    expect(result.overridden).toBe(true);
    expect(result.status).toBe('escalated');
    expect(result.treatmentPlan.dosage_and_timing).toBeNull();
    expect(result.treatmentPlan.withheld_reason).toBeTruthy();
  });

  it('allows healthy high-confidence prediction with empty citations to complete', () => {
    const healthyCv: CvServiceResponse = {
      quality_passed: true,
      quality_issue: null,
      crop: 'tomato',
      predictions: [
        {
          label: 'Healthy Tomato Leaf',
          category: 'healthy',
          confidence: 0.94,
          bbox: [0, 0, 100, 100],
        },
      ],
    };
    const healthyAgent: AgentDiagnosisResponse = {
      diagnosis_summary: 'Leaf appears healthy.',
      needs_expert_escalation: false,
      treatment_steps: ['Continue routine monitoring.'],
      dosage_and_timing: null,
      preventive_measures: ['Maintain regular irrigation'],
      uncertainty_notice: null,
      citations: [],
    };

    const result = applySafetyGate(healthyCv, healthyAgent, 0.7);
    expect(result.needsEscalation).toBe(false);
    expect(result.overridden).toBe(false);
    expect(result.status).toBe('completed');
    expect(result.citations).toEqual([]);
  });

  it('escalates with synthetic Unknown Condition when predictions array is empty', () => {
    const emptyCv: CvServiceResponse = {
      quality_passed: true,
      quality_issue: null,
      crop: null,
      predictions: [],
    };

    const result = applySafetyGate(emptyCv, sampleAgentResponse, 0.7);
    expect(result.topPrediction).toEqual({
      label: 'Unknown Condition',
      category: 'unknown',
      confidence: 0,
      bbox: [0, 0, 0, 0],
    });
    expect(result.needsEscalation).toBe(true);
    expect(result.overridden).toBe(true);
    expect(result.status).toBe('escalated');
    expect(result.treatmentPlan.dosage_and_timing).toBeNull();
  });
});

describe('scanService.createScan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws 400 when image file is missing', async () => {
    mockedFarmService.getOwnedFarm.mockResolvedValue(sampleFarm);

    await expect(
      createScan({
        userId: USER_ID,
        farmId: FARM_ID,
        file: undefined,
      }),
    ).rejects.toBeInstanceOf(BadRequestError);

    expect(mockedCvClient.predictCropImage).not.toHaveBeenCalled();
  });

  it('rejects blurry image with 422 without calling weather, S3, agent, or DB', async () => {
    mockedFarmService.getOwnedFarm.mockResolvedValue(sampleFarm);
    mockedCvClient.predictCropImage.mockResolvedValue({
      quality_passed: false,
      quality_issue: 'Image is too blurry to analyze.',
      crop: null,
      predictions: [],
    });

    await expect(
      createScan({
        userId: USER_ID,
        farmId: FARM_ID,
        file: sampleFile,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof UnprocessableEntityError &&
        err.statusCode === 422 &&
        err.code === 'IMAGE_QUALITY_REJECTED',
    );

    expect(mockedWeather.fetchWeatherSnapshot).not.toHaveBeenCalled();
    expect(mockedStorage.uploadScanImage).not.toHaveBeenCalled();
    expect(mockedAgentClient.generateDiagnosis).not.toHaveBeenCalled();
    expect(mockedScanRepo.createScan).not.toHaveBeenCalled();
  });

  it('calls deleteObjectBestEffort when DB insert fails after S3 upload', async () => {
    const uploadedKey = `scans/${FARM_ID}/uploaded.jpg`;
    mockedFarmService.getOwnedFarm.mockResolvedValue(sampleFarm);
    mockedCvClient.predictCropImage.mockResolvedValue(sampleCvFungalHigh);
    mockedWeather.fetchWeatherSnapshot.mockResolvedValue(sampleWeather);
    mockedStorage.uploadScanImage.mockResolvedValue({ imageKey: uploadedKey });
    mockedAgentClient.generateDiagnosis.mockResolvedValue(sampleAgentResponse);
    mockedScanRepo.createScan.mockRejectedValue(new Error('DB write failed'));
    mockedStorage.deleteObjectBestEffort.mockResolvedValue(undefined);

    await expect(
      createScan({
        userId: USER_ID,
        farmId: FARM_ID,
        file: sampleFile,
        farmerNotes: 'Lower leaves affected',
      }),
    ).rejects.toThrow('DB write failed');

    expect(mockedStorage.deleteObjectBestEffort).toHaveBeenCalledTimes(1);
    expect(mockedStorage.deleteObjectBestEffort).toHaveBeenCalledWith(uploadedKey);
  });

  it('returns ScanDto with presigned image_url and without internal image_key', async () => {
    mockedFarmService.getOwnedFarm.mockResolvedValue(sampleFarm);
    mockedCvClient.predictCropImage.mockResolvedValue(sampleCvFungalHigh);
    mockedWeather.fetchWeatherSnapshot.mockResolvedValue(sampleWeather);
    mockedStorage.uploadScanImage.mockResolvedValue({ imageKey: sampleScanRecord.image_key });
    mockedAgentClient.generateDiagnosis.mockResolvedValue(sampleAgentResponse);
    mockedScanRepo.createScan.mockResolvedValue(sampleScanRecord);
    mockedStorage.getSignedImageUrl.mockResolvedValue('https://signed.example.com/leaf.jpg');

    const dto = await createScan({
      userId: USER_ID,
      farmId: FARM_ID,
      file: sampleFile,
      farmerNotes: 'Lower leaves affected',
      requestId: 'req-123',
    });

    expect(mockedCvClient.predictCropImage).toHaveBeenCalledWith(
      expect.objectContaining({
        cropHint: sampleFarm.crop_type,
        requestId: 'req-123',
      }),
    );
    expect(dto.image_url).toBe('https://signed.example.com/leaf.jpg');
    expect(dto).not.toHaveProperty('image_key');
    expect(dto.expert_review).toBeNull();
    expect(dto.advisory_disclaimer).toBe(ADVISORY_DISCLAIMER);
  });
});

describe('chatService.sendScanMessage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws 404 when scan is missing or not owned by farmer', async () => {
    mockedScanRepo.findScanWithFarmForFarmer.mockResolvedValue(null);

    await expect(
      sendScanMessage(USER_ID, SCAN_ID, 'How often should I inspect?'),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(mockedAgentClient.sendFollowUpChat).not.toHaveBeenCalled();
    expect(mockedWithTransaction).not.toHaveBeenCalled();
  });

  it('skips DB transaction when Agent fails so no orphan user message is saved', async () => {
    mockedScanRepo.findScanWithFarmForFarmer.mockResolvedValue({
      scan: sampleScanRecord,
      farm: {
        region: sampleFarm.region,
        crop_type: sampleFarm.crop_type,
        planting_stage: sampleFarm.planting_stage,
      },
    });
    mockedChatRepo.getRecentMessages.mockResolvedValue([]);
    mockedAgentClient.sendFollowUpChat.mockRejectedValue(
      new ServiceUnavailableError('Agent unavailable'),
    );

    await expect(
      sendScanMessage(USER_ID, SCAN_ID, 'Can I spray today?'),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);

    expect(mockedWithTransaction).not.toHaveBeenCalled();
    expect(mockedChatRepo.insertMessagePair).not.toHaveBeenCalled();
  });

  it('persists refusal with isRefusal=true and empty citations', async () => {
    const fakeClient = {} as PoolClient;
    const userMessage: ChatMessageRecord = {
      id: '40000000-0000-4000-8000-000000000001',
      scan_id: SCAN_ID,
      sender: 'user',
      message_text: 'Give me an unapproved pesticide dose',
      citations_json: [],
      is_refusal: false,
      created_at: '2026-12-22T12:01:00.000Z',
    };
    const assistantMessage: ChatMessageRecord = {
      id: '40000000-0000-4000-8000-000000000002',
      scan_id: SCAN_ID,
      sender: 'assistant',
      message_text: 'I cannot provide unverified chemical dosage instructions.',
      citations_json: [],
      is_refusal: true,
      created_at: '2026-12-22T12:01:00.100Z',
    };

    mockedScanRepo.findScanWithFarmForFarmer.mockResolvedValue({
      scan: sampleScanRecord,
      farm: {
        region: sampleFarm.region,
        crop_type: sampleFarm.crop_type,
        planting_stage: sampleFarm.planting_stage,
      },
    });
    mockedChatRepo.getRecentMessages.mockResolvedValue([]);
    mockedAgentClient.sendFollowUpChat.mockResolvedValue({
      reply: assistantMessage.message_text,
      citations: [sampleCitation],
      refused: true,
      refusal_reason: 'NO_VERIFIED_CITATION',
    });
    mockedWithTransaction.mockImplementation(async (fn) => fn(fakeClient));
    mockedChatRepo.insertMessagePair.mockResolvedValue({ userMessage, assistantMessage });

    const result = await sendScanMessage(
      USER_ID,
      SCAN_ID,
      userMessage.message_text,
      'req-chat-1',
    );

    expect(mockedChatRepo.insertMessagePair).toHaveBeenCalledWith(fakeClient, {
      scanId: SCAN_ID,
      userText: userMessage.message_text,
      assistantText: assistantMessage.message_text,
      assistantCitations: [],
      isRefusal: true,
    });
    expect(result.refusal_reason).toBe('NO_VERIFIED_CITATION');
    expect(result.assistant_message.is_refusal).toBe(true);
    expect(result.advisory_disclaimer).toBe(ADVISORY_DISCLAIMER);
  });
});
