import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { resolveDatabaseSsl } from '../../src/config/database';
import { parseEnv } from '../../src/config/env';
import { buildS3ClientConfig, resolveStorageConfig } from '../../src/config/s3';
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
    expect(parsed.STORAGE_PROVIDER).toBe('testing');
    expect(parsed.AWS_REGION).toBe('testing');
    expect(parsed.S3_BUCKET).toBe('testing');
    expect(parsed.R2_BUCKET).toBe('testing');
    expect(parsed.CV_SERVICE_URL).toBe('testing');
    expect(parsed.AGENT_SERVICE_URL).toBe('testing');
    expect(parsed.RAG_SERVICE_URL).toBe('testing');
    expect(parsed.CONFIDENCE_THRESHOLD).toBe(0.7);
  });

  it('prefers AWS over Cloudflare R2 when both are provided', () => {
    const parsed = parseEnv({
      NODE_ENV: 'development',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'aws-key',
      AWS_SECRET_ACCESS_KEY: 'aws-secret',
      S3_BUCKET: 'aws-bucket',
      R2_ENDPOINT: 'https://abc123.r2.cloudflarestorage.com',
      R2_ACCESS_KEY_ID: 'r2-key',
      R2_SECRET_ACCESS_KEY: 'r2-secret',
      R2_BUCKET: 'r2-bucket',
    });
    expect(parsed.STORAGE_PROVIDER).toBe('aws');
    expect(resolveStorageConfig(parsed)).toMatchObject({
      provider: 'aws',
      region: 'us-east-1',
      bucket: 'aws-bucket',
      isConfigured: true,
    });
    const clientCfg = buildS3ClientConfig(parsed);
    expect(clientCfg.region).toBe('us-east-1');
    expect(clientCfg.endpoint).toBeUndefined();
    expect(clientCfg.credentials).toEqual({
      accessKeyId: 'aws-key',
      secretAccessKey: 'aws-secret',
    });
  });

  it('falls back to Cloudflare R2 when AWS is not provided (supporting unprefixed aliases)', () => {
    const parsed = parseEnv({
      NODE_ENV: 'development',
      END_POINT: 'https://abc123.r2.cloudflarestorage.com',
      ACCESS_KEY_ID: 'r2-key',
      SECRET_ACCESS_KEY: 'r2-secret',
      R2_BUCKET: 'agri-r2-bucket',
    });
    expect(parsed.STORAGE_PROVIDER).toBe('r2');
    expect(resolveStorageConfig(parsed)).toMatchObject({
      provider: 'r2',
      region: 'auto',
      bucket: 'agri-r2-bucket',
      endpoint: 'https://abc123.r2.cloudflarestorage.com',
      isConfigured: true,
    });
    const clientCfg = buildS3ClientConfig(parsed);
    expect(clientCfg.region).toBe('auto');
    expect(clientCfg.endpoint).toBe('https://abc123.r2.cloudflarestorage.com');
    expect(clientCfg.forcePathStyle).toBe(true);
    expect(clientCfg.requestChecksumCalculation).toBe('WHEN_REQUIRED');
    expect(clientCfg.responseChecksumValidation).toBe('WHEN_REQUIRED');
  });

  it('falls back to "testing" when R2 bucket is missing and AWS is empty', () => {
    const parsed = parseEnv({
      NODE_ENV: 'development',
      END_POINT: 'https://abc123.r2.cloudflarestorage.com',
      ACCESS_KEY_ID: 'r2-key',
      SECRET_ACCESS_KEY: 'r2-secret',
    });
    expect(parsed.STORAGE_PROVIDER).toBe('testing');
    expect(resolveStorageConfig(parsed).isConfigured).toBe(false);
  });

  it('accepts valid production configuration with Cloudflare R2 alone and open CORS', () => {
    const parsed = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@rds:5432/agri',
      JWT_SECRET: 'a-very-long-production-secret-string-at-least-32-chars',
      R2_ENDPOINT: 'https://abc123.r2.cloudflarestorage.com',
      R2_ACCESS_KEY_ID: 'r2-key',
      R2_SECRET_ACCESS_KEY: 'r2-secret',
      R2_BUCKET: 'agri-r2-prod',
      CV_SERVICE_URL: 'http://cv:8001',
      AGENT_SERVICE_URL: 'http://agent:8003',
      RAG_SERVICE_URL: 'http://rag:8002',
    });
    expect(parsed.STORAGE_PROVIDER).toBe('r2');
    expect(parsed.CORS_ORIGINS).toEqual([]);
    expect(parsed.WEATHER_TIMEOUT_MS).toBe(10000);
    expect(parsed.HEALTH_PROBE_TIMEOUT_MS).toBe(5000);
  });

  it('rejects production when neither AWS nor Cloudflare R2 is configured', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@rds:5432/agri',
        JWT_SECRET: 'a-very-long-production-secret-string-at-least-32-chars',
        CV_SERVICE_URL: 'http://cv:8001',
        AGENT_SERVICE_URL: 'http://agent:8003',
        RAG_SERVICE_URL: 'http://rag:8002',
        CORS_ORIGINS: 'https://app.example.com',
      }),
    ).toThrow(/Object storage is required in production/);
  });

  it('resolves strict TLS for managed cloud PostgreSQL hosts and sslmode=require', () => {
    expect(resolveDatabaseSsl('postgresql://u:p@host.oregon-postgres.render.com/db')).toEqual({
      rejectUnauthorized: true,
    });
    expect(resolveDatabaseSsl('postgresql://u:p@db.internal:5432/app?sslmode=require')).toEqual({
      rejectUnauthorized: true,
    });
    expect(resolveDatabaseSsl('postgresql://u:p@localhost:5432/app')).toBeUndefined();
    expect(
      resolveDatabaseSsl('postgresql://u:p@host.oregon-postgres.render.com/db?sslmode=disable'),
    ).toBeUndefined();
    expect(resolveDatabaseSsl('testing')).toBeUndefined();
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
