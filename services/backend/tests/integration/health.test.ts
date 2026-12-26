import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { probeHttpDependency } from '../../src/controllers/health.controller';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('health and baseline middleware', () => {
  it('returns 200 on GET /health/live with X-Request-Id header', async () => {
    const res = await request(app).get('/health/live');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptime_seconds).toBe('number');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns 503 on GET /health/ready when DB is using "testing" placeholder', async () => {
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.dependencies.database).toBe('not_configured');
  });

  it('returns structured 404 envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.request_id).toBeTruthy();
  });

  it('returns structured 400 on malformed JSON body', async () => {
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send('{bad-json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('reports cv-service down when both yolo_loaded and classifier_loaded are false', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ status: 'ok', yolo_loaded: false, classifier_loaded: false }),
        { status: 200 },
      ),
    );
    await expect(
      probeHttpDependency('http://cv.local:8001', 'cv-service', true, {
        requireLoadedCvModel: true,
      }),
    ).resolves.toBe('down');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ status: 'ok', yolo_loaded: true, classifier_loaded: false }),
        { status: 200 },
      ),
    );
    await expect(
      probeHttpDependency('http://cv.local:8001', 'cv-service', true, {
        requireLoadedCvModel: true,
      }),
    ).resolves.toBe('up');
  });
});
