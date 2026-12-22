import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseEnv } from '../../src/config/env';
import {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../src/utils/errors.util';
import { fetchJsonValidated } from '../../src/utils/http-client.util';
import { signAccessToken, verifyAccessToken } from '../../src/utils/jwt.util';
import { hashPassword, verifyPassword } from '../../src/utils/password.util';

describe('env parsing', () => {
  it('defaults empty secret and service vars to "testing" in development/test', () => {
    const parsed = parseEnv({ NODE_ENV: 'development' });
    expect(parsed.DATABASE_URL).toBe('testing');
    expect(parsed.JWT_SECRET).toBe('testing');
    expect(parsed.AWS_REGION).toBe('testing');
    expect(parsed.S3_BUCKET).toBe('testing');
    expect(parsed.CV_SERVICE_URL).toBe('testing');
    expect(parsed.AGENT_SERVICE_URL).toBe('testing');
    expect(parsed.RAG_SERVICE_URL).toBe('testing');
    expect(parsed.CONFIDENCE_THRESHOLD).toBe(0.7);
  });

  it('rejects empty or "testing" values in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'testing',
        JWT_SECRET: 'testing',
        AWS_REGION: 'us-east-1',
        S3_BUCKET: 'my-bucket',
        CV_SERVICE_URL: 'http://cv:8001',
        AGENT_SERVICE_URL: 'http://agent:8003',
        RAG_SERVICE_URL: 'http://rag:8002',
        CORS_ORIGINS: 'https://app.example.com',
      }),
    ).toThrow(/cannot be "testing" in production/);
  });

  it('accepts valid production configuration', () => {
    const parsed = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@rds:5432/agri',
      JWT_SECRET: 'a-very-long-production-secret-string-at-least-32-chars',
      AWS_REGION: 'us-east-1',
      S3_BUCKET: 'agri-scans',
      CV_SERVICE_URL: 'http://cv:8001',
      AGENT_SERVICE_URL: 'http://agent:8003',
      RAG_SERVICE_URL: 'http://rag:8002',
      CORS_ORIGINS: 'https://app.example.com',
    });
    expect(parsed.DATABASE_URL).toBe('postgres://user:pass@rds:5432/agri');
    expect(parsed.CORS_ORIGINS).toEqual(['https://app.example.com']);
  });
});

describe('password & jwt utils', () => {
  it('hashes and verifies passwords', async () => {
    const hash = await hashPassword('StrongPass123!');
    expect(hash).not.toBe('StrongPass123!');
    expect(await verifyPassword('StrongPass123!', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('signs and verifies HS256 access tokens', () => {
    const { token, expiresIn } = signAccessToken('user-uuid-1', 'farmer');
    expect(expiresIn).toBe('24h');
    const payload = verifyAccessToken(token);
    expect(payload.sub).toBe('user-uuid-1');
    expect(payload.role).toBe('farmer');
  });

  it('rejects malformed tokens', () => {
    expect(() => verifyAccessToken('not-a-jwt')).toThrow(UnauthorizedError);
  });
});

describe('http-client util', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses valid JSON response matching schema', async () => {
    const schema = z.object({ ok: z.boolean() });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const result = await fetchJsonValidated('http://example.local/health', schema, {
      timeoutMs: 1000,
      serviceName: 'test-svc',
      requestId: 'req-123',
    });
    expect(result).toEqual({ ok: true });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://example.local/health',
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Request-Id': 'req-123' }),
      }),
    );
  });

  it('maps invalid schema to BadGatewayError (502)', async () => {
    const schema = z.object({ ok: z.boolean() });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ wrong: 'shape' }), { status: 200 }),
    );
    await expect(
      fetchJsonValidated('http://example.local/health', schema, {
        timeoutMs: 1000,
        serviceName: 'test-svc',
      }),
    ).rejects.toBeInstanceOf(BadGatewayError);
  });

  it('maps AbortError to GatewayTimeoutError (504)', async () => {
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(abortErr);
    await expect(
      fetchJsonValidated('http://example.local/health', z.any(), {
        timeoutMs: 100,
        serviceName: 'test-svc',
      }),
    ).rejects.toBeInstanceOf(GatewayTimeoutError);
  });

  it('maps network failure to ServiceUnavailableError (503)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await expect(
      fetchJsonValidated('http://example.local/health', z.any(), {
        timeoutMs: 1000,
        serviceName: 'test-svc',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableError);
  });
});
