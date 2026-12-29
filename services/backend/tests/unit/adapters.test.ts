import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadGatewayError, ServiceUnavailableError } from '../../src/utils/errors.util';
import { logger } from '../../src/utils/logger.util';
import type { WeatherSnapshot } from '../../src/types/weather.types';

const { mockS3Send, mockGetSignedUrl, mockS3State, mockServicesState } = vi.hoisted(() => ({
  mockS3Send: vi.fn(),
  mockGetSignedUrl: vi.fn(),
  mockS3State: {
    region: 'testing',
    bucket: 'testing',
    signedUrlTtlSeconds: 900,
    isConfigured: false,
  },
  mockServicesState: {
    cv: {
      name: 'cv-service',
      baseUrl: 'http://cv.local:8001',
      apiKey: '',
      timeoutMs: 1000,
      isConfigured: false,
    },
    agent: {
      name: 'agent-service',
      baseUrl: 'http://agent.local:8003',
      timeoutMs: 1000,
      isConfigured: false,
    },
    rag: {
      name: 'rag-service',
      baseUrl: 'http://rag.local:8002',
      apiKey: '',
      timeoutMs: 1000,
      ingestTimeoutMs: 2000,
      isConfigured: false,
    },
    weather: {
      provider: 'open-meteo',
      baseUrl: 'https://api.open-meteo.com/v1/forecast',
      timeoutMs: 1000,
    },
  },
}));

vi.mock('../../src/config/s3', () => ({
  s3Config: mockS3State,
  getS3Client: () => ({ send: mockS3Send }),
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

vi.mock('../../src/config/services', () => ({
  servicesConfig: mockServicesState,
}));

import {
  deleteObjectBestEffort,
  getSignedImageUrl,
  uploadScanImage,
} from '../../src/services/storage.service';
import { fetchWeatherSnapshot } from '../../src/services/weather.service';
import { predictCropImage } from '../../src/services/cv-client.service';
import {
  generateDiagnosis,
  parseAgentSources,
  sendFollowUpChat,
} from '../../src/services/agent-client.service';
import {
  ingestDocument,
  normalizeConditionLabel,
  normalizeCropForRag,
  normalizeRagPassages,
  searchProtocols,
  updateDocument,
} from '../../src/services/rag-client.service';

const sampleWeather: WeatherSnapshot = {
  status: 'ok',
  provider: 'open-meteo',
  temperature_c: 22.5,
  relative_humidity_pct: 70,
  precipitation_probability_pct: 40,
  rainfall_mm_current: 0.2,
  forecast_summary: 'Mild and partly cloudy',
  latitude: 9.0,
  longitude: 38.7,
  fetched_at: '2026-12-22T20:00:00.000Z',
};

const sampleScanContext = {
  farm_region: 'Oromia',
  crop_type: 'tomato',
  planting_stage: 'vegetative',
  farmer_notes: null,
};

beforeEach(() => {
  mockS3State.isConfigured = false;
  mockS3State.bucket = 'testing';
  mockServicesState.cv.isConfigured = false;
  mockServicesState.cv.apiKey = '';
  mockServicesState.agent.isConfigured = false;
  mockServicesState.rag.isConfigured = false;
  mockServicesState.rag.apiKey = '';
  mockS3Send.mockReset();
  mockGetSignedUrl.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('storage.service', () => {
  it('handles unconfigured S3 safely', async () => {
    await expect(
      uploadScanImage({
        farmId: 'farm-1',
        buffer: Buffer.from('img'),
        mimeType: 'image/jpeg',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'STORAGE_NOT_CONFIGURED',
    });

    await expect(getSignedImageUrl('scans/farm-1/abc.jpg')).resolves.toBeNull();
    await expect(deleteObjectBestEffort('scans/farm-1/abc.jpg')).resolves.toBeUndefined();
    expect(mockS3Send).not.toHaveBeenCalled();
  });

  it('uploads with private PutObjectCommand, signs GET URL, and swallows delete errors', async () => {
    mockS3State.isConfigured = true;
    mockS3State.bucket = 'agri-scans';
    mockS3Send.mockResolvedValueOnce({});

    const { imageKey } = await uploadScanImage({
      farmId: 'farm-42',
      buffer: Buffer.from('png-bytes'),
      mimeType: 'image/png',
    });

    expect(imageKey).toMatch(/^scans\/farm-42\/[0-9a-f-]+\.png$/);
    const putCommand = mockS3Send.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(putCommand.input).toMatchObject({
      Bucket: 'agri-scans',
      Key: imageKey,
      ContentType: 'image/png',
    });
    expect(putCommand.input.ACL).toBeUndefined();

    mockGetSignedUrl.mockResolvedValueOnce('https://signed.example/img');
    await expect(getSignedImageUrl(imageKey)).resolves.toBe('https://signed.example/img');

    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    mockS3Send.mockRejectedValueOnce(new Error('S3 delete error'));
    await expect(deleteObjectBestEffort(imageKey)).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});

describe('weather.service', () => {
  it('parses Open-Meteo response and computes max precipitation probability', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 24.3,
            relative_humidity_2m: 82,
            precipitation: 1.5,
          },
          hourly: {
            precipitation_probability: [10, null, 65, 40],
          },
        }),
        { status: 200 },
      ),
    );

    const snapshot = await fetchWeatherSnapshot(9.03, 38.74);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(calledUrl.searchParams.get('current')).toBe(
      'temperature_2m,relative_humidity_2m,precipitation',
    );
    expect(calledUrl.searchParams.get('hourly')).toBe('precipitation_probability');
    expect(calledUrl.searchParams.get('forecast_days')).toBe('1');
    expect(calledUrl.searchParams.get('latitude')).toBe('9.03');
    expect(calledUrl.searchParams.get('longitude')).toBe('38.74');

    expect(snapshot.status).toBe('ok');
    if (snapshot.status === 'ok') {
      expect(snapshot.provider).toBe('open-meteo');
      expect(snapshot.temperature_c).toBe(24.3);
      expect(snapshot.relative_humidity_pct).toBe(82);
      expect(snapshot.rainfall_mm_current).toBe(1.5);
      expect(snapshot.precipitation_probability_pct).toBe(65);
      expect(snapshot.forecast_summary).toContain('24.3°C');
      expect(snapshot.forecast_summary).toContain('65%');
    }
  });

  it('defaults precipitation probability to 0 when hourly data is missing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 20,
            relative_humidity_2m: 50,
            precipitation: 0,
          },
        }),
        { status: 200 },
      ),
    );

    const snapshot = await fetchWeatherSnapshot(1, 2);
    expect(snapshot.status).toBe('ok');
    if (snapshot.status === 'ok') {
      expect(snapshot.precipitation_probability_pct).toBe(0);
    }
  });

  it('fails open with unavailable snapshot on error', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network down'));

    const snapshot = await fetchWeatherSnapshot(9.03, 38.74);

    expect(snapshot).toMatchObject({
      status: 'unavailable',
      provider: 'open-meteo',
      error: 'WEATHER_UPSTREAM_FAILED',
      latitude: 9.03,
      longitude: 38.74,
    });
    expect(snapshot.fetched_at).toBeTruthy();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});

describe('cv-client.service', () => {
  it('throws 503 UPSTREAM_NOT_CONFIGURED when CV service is unconfigured', async () => {
    await expect(
      predictCropImage({
        buffer: Buffer.from('jpeg'),
        filename: 'leaf.jpg',
        mimeType: 'image/jpeg',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'UPSTREAM_NOT_CONFIGURED',
    });
  });

  it('sends multipart image and normalizes category strings', async () => {
    mockServicesState.cv.isConfigured = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          quality_passed: true,
          quality_issue: null,
          crop: 'tomato',
          severity_pct: 24.5,
          needs_expert_escalation: false,
          model_mode: 'two_stage_onnx_fp32',
          metrics: {
            width: 640,
            height: 480,
            blur_laplacian: 145.2,
            mean_brightness: 120.4,
            file_size_bytes: 54321,
          },
          predictions: [
            {
              label: 'Nitrogen deficiency',
              category: '  Nutrient Deficiency  ',
              confidence: 0.88,
              bbox: [0.1, 0.2, 0.7, 0.8],
            },
            {
              label: 'Early blight',
              category: ' FUNGAL ',
              confidence: 0.62,
              bbox: [10, 20, 30, 40],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const result = await predictCropImage({
      buffer: Buffer.from('fake-image'),
      filename: 'leaf.jpg',
      mimeType: 'image/jpeg',
      cropHint: 'tomato',
      requestId: 'req-cv-1',
    });

    expect(result.predictions[0].category).toBe('nutrient_deficiency');
    expect(result.predictions[1].category).toBe('fungal');
    expect(result.severity_pct).toBe(24.5);
    expect(result.needs_expert_escalation).toBe(false);
    expect(result.model_mode).toBe('two_stage_onnx_fp32');
    expect(result.metrics).toEqual({
      width: 640,
      height: 480,
      blur_laplacian: 145.2,
      mean_brightness: 120.4,
      file_size_bytes: 54321,
    });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('http://cv.local:8001/predict');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ 'X-Request-Id': 'req-cv-1' });
    expect(init?.body).toBeInstanceOf(FormData);
    const form = init?.body as FormData;
    expect(form.get('image')).toBeInstanceOf(Blob);
    expect(form.get('crop_hint')).toBe('tomato');
    expect(form.get('confidence_threshold')).toBeNull();
    expect((init?.headers as Record<string, string>)['X-API-Key']).toBeUndefined();
  });

  it('sends X-API-Key header when CV_API_KEY is configured', async () => {
    mockServicesState.cv.isConfigured = true;
    mockServicesState.cv.apiKey = 'secret-cv-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          quality_passed: true,
          quality_issue: null,
          crop: 'coffee',
          predictions: [
            {
              label: 'Coffee Leaf Rust',
              category: 'fungal',
              confidence: 0.91,
              bbox: [10, 15, 200, 220],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    await predictCropImage({
      buffer: Buffer.from('fake-image'),
      filename: 'coffee.jpg',
      mimeType: 'image/jpeg',
      cropHint: 'coffee',
    });

    const [, init] = fetchSpy.mock.calls[0];
    expect(init?.headers).toMatchObject({ 'X-API-Key': 'secret-cv-key' });
  });

  it('throws 502 BadGatewayError on invalid category or out-of-range confidence', async () => {
    mockServicesState.cv.isConfigured = true;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          quality_passed: true,
          quality_issue: null,
          crop: 'tomato',
          predictions: [
            {
              label: 'Unknown',
              category: 'alien_blight',
              confidence: 0.8,
              bbox: [0, 0, 1, 1],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    await expect(
      predictCropImage({
        buffer: Buffer.from('fake'),
        filename: 'leaf.jpg',
        mimeType: 'image/jpeg',
      }),
    ).rejects.toBeInstanceOf(BadGatewayError);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          quality_passed: true,
          quality_issue: null,
          crop: 'tomato',
          predictions: [
            {
              label: 'Blight',
              category: 'fungal',
              confidence: 1.5,
              bbox: [0, 0, 1, 1],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    await expect(
      predictCropImage({
        buffer: Buffer.from('fake'),
        filename: 'leaf.jpg',
        mimeType: 'image/jpeg',
      }),
    ).rejects.toBeInstanceOf(BadGatewayError);
  });
});

describe('agent-client.service', () => {
  it('throws 503 UPSTREAM_NOT_CONFIGURED when unconfigured', async () => {
    await expect(
      generateDiagnosis({
        scan_id: 'scan-1',
        farm_id: 'farm-1',
        scan_context: sampleScanContext,
        cv_result: {
          quality_passed: true,
          quality_issue: null,
          crop: 'tomato',
          predictions: [],
        },
        weather: sampleWeather,
        confidence_threshold: 0.7,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);

    await expect(
      sendFollowUpChat({
        scan_id: 'scan-1',
        farm_id: 'farm-1',
        scan_context: sampleScanContext,
        cv_result: {
          label: 'Early blight',
          category: 'fungal',
          confidence: 0.9,
          crop: 'tomato',
          bounding_boxes: [],
        },
        weather: sampleWeather,
        treatment_plan: {},
        citations: [],
        history: [],
        message: 'When should I spray?',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'UPSTREAM_NOT_CONFIGURED',
    });
  });

  it('calls POST /agent/assess and maps live AgentInput/AgentOutput for diagnose and chat', async () => {
    mockServicesState.agent.isConfigured = true;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            scan_id: 'scan-1',
            status: 'preliminary',
            diagnosis: 'Early blight',
            confidence: 0.89,
            explanation: 'Early blight detected.',
            recommendations: ['Remove affected leaves'],
            sources: ['Extension Guide - https://example.org/g'],
            warning: 'Verify with an agronomist.',
            needs_expert_review: false,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            scan_id: 'scan-1',
            status: 'review',
            diagnosis: null,
            confidence: null,
            explanation: 'Consult an agricultural expert before spraying.',
            recommendations: [],
            sources: [],
            warning: 'Disease prediction confidence is too low.',
            needs_expert_review: true,
          }),
          { status: 200 },
        ),
      );

    const diagnosis = await generateDiagnosis(
      {
        scan_id: 'scan-1',
        farm_id: 'farm-1',
        scan_context: sampleScanContext,
        cv_result: {
          quality_passed: true,
          quality_issue: null,
          crop: 'tomato',
          predictions: [
            { label: 'Early Blight', category: 'fungal', confidence: 0.89, bbox: [10.4, 20.6, 30.2, 40.8] },
          ],
        },
        rag_result: { passages: [] },
        weather: sampleWeather,
        confidence_threshold: 0.7,
      },
      'req-agent-1',
    );

    expect(fetchSpy.mock.calls[0][0]).toBe('http://agent.local:8003/agent/assess');
    const sentDiagBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sentDiagBody).toMatchObject({
      scan_id: 'scan-1',
      farm_id: 'farm-1',
      crop: 'tomato',
      growth_stage: 'vegetative',
      rag_result: { passages: [] },
      user_question: null,
      weather: {
        temperature_c: 22.5,
        humidity_percent: 70,
        rainfall_probability: 40,
        source: 'open-meteo',
        observed_at: sampleWeather.fetched_at,
      },
    });
    expect(sentDiagBody.cv_result.predictions[0].bbox).toEqual([10, 21, 30, 41]);

    expect(diagnosis).toEqual({
      diagnosis_summary: 'Early blight detected.',
      needs_expert_escalation: false,
      treatment_steps: ['Remove affected leaves'],
      dosage_and_timing: null,
      preventive_measures: [],
      uncertainty_notice: 'Verify with an agronomist.',
      citations: [{ source_title: 'Extension Guide', source_url: 'https://example.org/g' }],
    });

    const chat = await sendFollowUpChat(
      {
        scan_id: 'scan-1',
        farm_id: 'farm-1',
        scan_context: sampleScanContext,
        cv_result: {
          label: 'Early blight',
          category: 'fungal',
          confidence: 0.9,
          crop: 'tomato',
          bounding_boxes: [],
        },
        weather: sampleWeather,
        treatment_plan: diagnosis,
        citations: diagnosis.citations,
        history: [{ sender: 'user', message_text: 'Hi' }],
        message: 'When should I spray?',
      },
      'req-agent-2',
    );

    const sentChatBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(sentChatBody.user_question).toContain('Farmer: Hi');
    expect(sentChatBody.user_question).toContain('Follow-up question from farmer: When should I spray?');
    expect(chat).toEqual({
      reply:
        'Consult an agricultural expert before spraying.\n\nDisease prediction confidence is too low.',
      citations: [],
      refused: false,
      refusal_reason: null,
    });
  });

  it('parses agent source strings with title-url separator, bare URL, and passage match', () => {
    const passages = [
      {
        chunk_id: 'doc_1',
        text: 'Guide text',
        source_title: 'FAO Tomato Guide',
        source_url: 'https://example.org/fao',
        relevance_score: 0.9,
      },
    ];
    expect(
      parseAgentSources(
        ['FAO Guide - https://example.org/a', 'https://example.org/fao', 'doc_1'],
        passages,
      ),
    ).toEqual([
      { source_title: 'FAO Guide', source_url: 'https://example.org/a' },
      { source_title: 'FAO Tomato Guide', source_url: 'https://example.org/fao' },
    ]);
  });
});

describe('rag-client.service', () => {
  it('throws 503 UPSTREAM_NOT_CONFIGURED for search, ingest, and update when unconfigured', async () => {
    await expect(searchProtocols({ q: 'blight' })).rejects.toMatchObject({
      statusCode: 503,
      code: 'UPSTREAM_NOT_CONFIGURED',
    });
    await expect(
      ingestDocument({
        buffer: Buffer.from('doc'),
        filename: 'guide.pdf',
        mimeType: 'application/pdf',
        metadata: { source_title: 'Guide' },
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'UPSTREAM_NOT_CONFIGURED',
    });
    await expect(
      updateDocument('doc-1', { metadata: { source_title: 'Updated' } }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'UPSTREAM_NOT_CONFIGURED',
    });
  });

  it('forwards search query params, multipart ingest, and JSON/multipart update', async () => {
    mockServicesState.rag.isConfigured = true;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [{ id: 'p1' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ document_id: 'd1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ updated: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ replaced: true }), { status: 200 }));

    const searchRes = await searchProtocols(
      { q: 'early blight', crop: 'tomato', top_k: 5 },
      'req-rag-1',
    );
    expect(searchRes).toEqual({ results: [{ id: 'p1' }] });
    const searchUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(searchUrl.pathname).toBe('/protocols');
    expect(searchUrl.searchParams.get('q')).toBe('early blight');
    expect(searchUrl.searchParams.get('crop')).toBe('tomato');
    expect(searchUrl.searchParams.get('top_k')).toBe('5');

    const ingestRes = await ingestDocument(
      {
        buffer: Buffer.from('pdf-data'),
        filename: 'blight.pdf',
        mimeType: 'application/pdf',
        metadata: { source_title: 'FAO Tomato Guide', crop: 'tomato' },
      },
      'req-rag-2',
    );
    expect(ingestRes).toEqual({ document_id: 'd1' });
    const ingestBody = fetchSpy.mock.calls[1][1]?.body as FormData;
    expect(ingestBody).toBeInstanceOf(FormData);
    expect(ingestBody.get('file')).toBeInstanceOf(Blob);
    expect(ingestBody.get('source_title')).toBe('FAO Tomato Guide');
    expect(ingestBody.get('crop')).toBe('tomato');

    const metaUpdateRes = await updateDocument(
      'doc/with space',
      { metadata: { source_title: 'Updated Title' } },
      'req-rag-3',
    );
    expect(metaUpdateRes).toEqual({ updated: true });
    expect(fetchSpy.mock.calls[2][0]).toBe('http://rag.local:8002/documents/doc%2Fwith%20space');
    expect(fetchSpy.mock.calls[2][1]?.headers).toMatchObject({
      'Content-Type': 'application/json',
      'X-Request-Id': 'req-rag-3',
    });

    const fileUpdateRes = await updateDocument('doc-2', {
      buffer: Buffer.from('new-content'),
      filename: 'guide-v2.md',
      mimeType: 'text/markdown',
      metadata: { condition: 'early_blight' },
    });
    expect(fileUpdateRes).toEqual({ replaced: true });
    const fileUpdateBody = fetchSpy.mock.calls[3][1]?.body as FormData;
    expect(fileUpdateBody).toBeInstanceOf(FormData);
    expect(fileUpdateBody.get('file')).toBeInstanceOf(Blob);
    expect(fileUpdateBody.get('condition')).toBe('early_blight');
  });

  it('normalizes live FarmPrint /protocols passages, crop aliases, and CV labels', () => {
    expect(normalizeCropForRag('corn')).toBe('maize');
    expect(normalizeCropForRag('Tomato')).toBe('tomato');
    expect(normalizeConditionLabel('Corn_Common_Rust')).toBe('common rust');
    expect(normalizeConditionLabel('Tomato_Early_Blight')).toBe('early blight');
    expect(normalizeConditionLabel('Early Blight')).toBe('Early Blight');

    const mapped = normalizeRagPassages({
      results: [
        {
          document_id: 'doc-maize-1',
          page_number: 2,
          passage: 'Common rust causes yellowing.',
          source_title: 'Major Maize Diseases in Ethiopia',
          source_url: null,
          score: 0.9965,
        },
      ],
    });
    expect(mapped).toEqual([
      {
        chunk_id: 'doc-maize-1_p2_1',
        text: 'Common rust causes yellowing.',
        source_title: 'Major Maize Diseases in Ethiopia',
        source_url: '',
        relevance_score: 0.9965,
      },
    ]);
  });

  it('strips trailing hyphen and deduplicates agent sources', () => {
    expect(
      parseAgentSources([
        'Gidi M. Maize Guide - ',
        'Gidi M. Maize Guide - ',
        'Maize Diseases - ',
      ]),
    ).toEqual([
      { source_title: 'Gidi M. Maize Guide', source_url: '' },
      { source_title: 'Maize Diseases', source_url: '' },
    ]);
  });

  it('uses live RAG LLM endpoint (/api/v1/rag/query) for follow-up chat when RAG is configured', async () => {
    mockServicesState.rag.isConfigured = true;
    mockServicesState.agent.isConfigured = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          generated_answer: 'Plant resistant maize varieties and rotate crops.',
          evidence_sufficient: true,
          confidence: 0.99,
          support_status: 'grounded',
          citations: ['[Ethiopian Guidance] Gidi M. 2023, p. 6'],
          retrieved_chunks: [{ document_title: 'Gidi M.', source_url: null, page_number: 6 }],
        }),
        { status: 200 },
      ),
    );

    const reply = await sendFollowUpChat(
      {
        scan_id: 'scan-1',
        farm_id: 'farm-1',
        scan_context: { ...sampleScanContext, crop_type: 'corn' },
        cv_result: {
          label: 'Corn_Common_Rust',
          category: 'fungal',
          confidence: 0.92,
          crop: 'corn',
          bounding_boxes: [],
        },
        weather: sampleWeather,
        treatment_plan: {},
        citations: [],
        history: [{ sender: 'user', message_text: 'Is this rust?' }],
        message: 'Can I prevent it with resistant seeds?',
      },
      'req-chat-rag',
    );

    expect(fetchSpy.mock.calls[0][0]).toBe('http://rag.local:8002/api/v1/rag/query');
    const sent = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sent.crop).toBe('maize');
    expect(sent.disease).toBe('common rust');
    expect(sent.question).toContain('maize');
    expect(sent.question).toContain('common rust');
    expect(sent.question).toContain('Can I prevent it with resistant seeds?');
    expect(sent.question).not.toContain('Previous conversation');
    expect(sent.question).not.toContain('Helpful advisory context');
    expect(reply).toEqual({
      reply: 'Plant resistant maize varieties and rotate crops.',
      citations: [{ source_title: '[Ethiopian Guidance] Gidi M. 2023, p. 6', source_url: '' }],
      refused: false,
      refusal_reason: null,
    });
  });

  it('disambiguates non-maize rust labels for RAG without altering maize common rust', async () => {
    const { disambiguateNonMaizeRust } = await import('../../src/services/rag-client.service');
    expect(disambiguateNonMaizeRust('Which coffee genotypes resist leaf rust?', 'coffee')).toBe(
      'Which coffee genotypes resist Hemileia vastatrix (CLR)?',
    );
    expect(disambiguateNonMaizeRust('wheat stripe rust control', 'wheat')).toBe(
      'Puccinia striiformis (YR) control',
    );
    expect(disambiguateNonMaizeRust('bean rust symptoms', 'bean')).toBe(
      'Uromyces appendiculatus symptoms',
    );
    expect(disambiguateNonMaizeRust('cedar apple rust', 'apple')).toBe(
      'Gymnosporangium juniperi-virginianae',
    );
    expect(disambiguateNonMaizeRust('common rust on maize', 'maize')).toBe(
      'common rust on maize',
    );
  });

  it('deduplicates RAG citations that differ only by chunk/page suffix', async () => {
    mockServicesState.rag.isConfigured = true;
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          generated_answer: 'Use resistant cultivars.',
          evidence_sufficient: true,
          confidence: 0.99,
          citations: [
            '[Ethiopian Guidance] Gidi M. 2023 — Disease Yield Loss, p. 2',
            '[Ethiopian Guidance] Gidi M. 2023 — Conclusions, p. 6',
            'Maize Diseases — Rusts, p. 13',
          ],
          retrieved_chunks: [
            { document_title: 'Gidi M.', source_url: null, page_number: 2 },
            { document_title: 'Gidi M.', source_url: null, page_number: 6 },
            { document_title: 'Maize Diseases', source_url: null, page_number: 13 },
          ],
        }),
        { status: 200 },
      ),
    );

    const reply = await sendFollowUpChat({
      scan_id: 'scan-2',
      farm_id: 'farm-1',
      scan_context: { ...sampleScanContext, crop_type: 'maize' },
      cv_result: {
        label: 'common rust',
        category: 'fungal',
        confidence: 0.9,
        crop: 'maize',
        bounding_boxes: [],
      },
      weather: sampleWeather,
      treatment_plan: {},
      citations: [],
      history: [],
      message: 'How do I prevent rust?',
    });
    expect(reply.citations).toEqual([
      { source_title: '[Ethiopian Guidance] Gidi M. 2023', source_url: '' },
      { source_title: 'Maize Diseases', source_url: '' },
    ]);
  });

  it('handles greetings warmly without forcing a RAG disease report', async () => {
    mockServicesState.rag.isConfigured = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const reply = await sendFollowUpChat({
      scan_id: 'scan-3',
      farm_id: 'farm-1',
      scan_context: { ...sampleScanContext, crop_type: 'corn' },
      cv_result: {
        label: 'Corn_Common_Rust',
        category: 'fungal',
        confidence: 0.91,
        crop: 'corn',
        bounding_boxes: [],
      },
      weather: sampleWeather,
      treatment_plan: {},
      citations: [],
      history: [],
      message: 'hi',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(reply.reply).toContain('Hello!');
    expect(reply.reply).toContain('common rust');
    expect(reply.citations).toEqual([]);
  });
});
