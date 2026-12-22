import 'dotenv/config';
import { z } from 'zod';

export type NodeEnv = 'development' | 'test' | 'production';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return val.trim().toLowerCase() === 'true';
  });

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_PREFIX: z.string().trim().min(1).default('/api/v1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default(''),

  DATABASE_URL: z.string().default(''),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_QUERY_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(10000),

  JWT_SECRET: z.string().default(''),
  JWT_EXPIRES_IN: z.string().trim().min(1).default('24h'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

  AWS_REGION: z.string().default(''),
  AWS_ACCESS_KEY_ID: z.string().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().default(''),
  S3_BUCKET: z.string().default(''),
  S3_ENDPOINT: z.string().default(''),
  S3_FORCE_PATH_STYLE: booleanFromEnv.default(false),
  S3_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(604800).default(900),

  CV_SERVICE_URL: z.string().default(''),
  CV_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(15000),
  AGENT_SERVICE_URL: z.string().default(''),
  AGENT_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(30000),
  RAG_SERVICE_URL: z.string().default(''),
  RAG_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(15000),
  RAG_INGEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(60000),

  WEATHER_PROVIDER: z.string().trim().min(1).default('open-meteo'),
  WEATHER_API_BASE_URL: z
    .string()
    .trim()
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
  WEATHER_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(4000),

  MAX_IMAGE_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
  MAX_KB_DOC_SIZE_MB: z.coerce.number().int().min(1).max(100).default(25),
  CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.7),
  CHAT_HISTORY_LIMIT: z.coerce.number().int().min(1).max(50).default(12),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  SCAN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),

  ALERT_WINDOW_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  ALERT_SPIKE_MIN_COUNT: z.coerce.number().int().min(1).default(3),
  ALERT_SPIKE_MULTIPLIER: z.coerce.number().min(1).default(2.0),
  ALERT_HUMIDITY_PCT: z.coerce.number().min(0).max(100).default(80),
  ALERT_RAIN_PROB_PCT: z.coerce.number().min(0).max(100).default(60),
  ALERT_TEMP_MIN_C: z.coerce.number().default(15),
  ALERT_TEMP_MAX_C: z.coerce.number().default(30),
});

export interface AppEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  API_PREFIX: string;
  LOG_LEVEL: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  CORS_ORIGINS: string[];

  DATABASE_URL: string;
  DB_POOL_MAX: number;
  DB_QUERY_TIMEOUT_MS: number;

  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  BCRYPT_SALT_ROUNDS: number;

  AWS_REGION: string;
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
  S3_BUCKET: string;
  S3_ENDPOINT: string;
  S3_FORCE_PATH_STYLE: boolean;
  S3_SIGNED_URL_TTL_SECONDS: number;

  CV_SERVICE_URL: string;
  CV_SERVICE_TIMEOUT_MS: number;
  AGENT_SERVICE_URL: string;
  AGENT_SERVICE_TIMEOUT_MS: number;
  RAG_SERVICE_URL: string;
  RAG_SERVICE_TIMEOUT_MS: number;
  RAG_INGEST_TIMEOUT_MS: number;

  WEATHER_PROVIDER: string;
  WEATHER_API_BASE_URL: string;
  WEATHER_TIMEOUT_MS: number;

  MAX_IMAGE_SIZE_MB: number;
  MAX_KB_DOC_SIZE_MB: number;
  CONFIDENCE_THRESHOLD: number;
  CHAT_HISTORY_LIMIT: number;

  RATE_LIMIT_WINDOW_MS: number;
  AUTH_RATE_LIMIT_MAX: number;
  SCAN_RATE_LIMIT_MAX: number;
  CHAT_RATE_LIMIT_MAX: number;

  ALERT_WINDOW_DAYS: number;
  ALERT_SPIKE_MIN_COUNT: number;
  ALERT_SPIKE_MULTIPLIER: number;
  ALERT_HUMIDITY_PCT: number;
  ALERT_RAIN_PROB_PCT: number;
  ALERT_TEMP_MIN_C: number;
  ALERT_TEMP_MAX_C: number;
}

export const TESTING_PLACEHOLDER = 'testing';

export function isTestingValue(value: string | undefined): boolean {
  return !value || value.trim() === '' || value.trim() === TESTING_PLACEHOLDER;
}

export function isConfiguredUrl(value: string | undefined): boolean {
  if (isTestingValue(value)) return false;
  try {
    const parsed = new URL(value!.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveRequiredSecretOrService(
  raw: string,
  field: string,
  isProduction: boolean,
  errors: string[],
  options?: { minProdLength?: number; requireUrl?: boolean },
): string {
  const trimmed = raw.trim();

  if (trimmed === '') {
    if (isProduction) {
      errors.push(`${field} is required in production`);
      return '';
    }
    return TESTING_PLACEHOLDER;
  }

  if (trimmed === TESTING_PLACEHOLDER) {
    if (isProduction) {
      errors.push(`${field} cannot be "${TESTING_PLACEHOLDER}" in production`);
      return '';
    }
    return TESTING_PLACEHOLDER;
  }

  if (options?.minProdLength && isProduction && trimmed.length < options.minProdLength) {
    errors.push(`${field} must be at least ${options.minProdLength} characters in production`);
  }

  if (options?.requireUrl && !isConfiguredUrl(trimmed)) {
    errors.push(`${field} must be a valid http(s) URL`);
  }

  return trimmed;
}

export function parseEnv(source: NodeJS.ProcessEnv): AppEnv {
  const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const raw = parsed.data;
  const isProduction = raw.NODE_ENV === 'production';
  const errors: string[] = [];

  const DATABASE_URL = resolveRequiredSecretOrService(
    raw.DATABASE_URL,
    'DATABASE_URL',
    isProduction,
    errors,
  );
  const JWT_SECRET = resolveRequiredSecretOrService(
    raw.JWT_SECRET,
    'JWT_SECRET',
    isProduction,
    errors,
    { minProdLength: 32 },
  );
  const AWS_REGION = resolveRequiredSecretOrService(
    raw.AWS_REGION,
    'AWS_REGION',
    isProduction,
    errors,
  );
  const AWS_ACCESS_KEY_ID = isProduction
    ? raw.AWS_ACCESS_KEY_ID.trim() // IAM instance role allowed on EC2 in production
    : resolveRequiredSecretOrService(raw.AWS_ACCESS_KEY_ID, 'AWS_ACCESS_KEY_ID', false, errors);
  const AWS_SECRET_ACCESS_KEY = isProduction
    ? raw.AWS_SECRET_ACCESS_KEY.trim() // IAM instance role allowed on EC2 in production
    : resolveRequiredSecretOrService(
        raw.AWS_SECRET_ACCESS_KEY,
        'AWS_SECRET_ACCESS_KEY',
        false,
        errors,
      );
  const S3_BUCKET = resolveRequiredSecretOrService(
    raw.S3_BUCKET,
    'S3_BUCKET',
    isProduction,
    errors,
  );
  const S3_ENDPOINT = raw.S3_ENDPOINT.trim();
  if (S3_ENDPOINT !== '' && S3_ENDPOINT !== TESTING_PLACEHOLDER && !isConfiguredUrl(S3_ENDPOINT)) {
    errors.push('S3_ENDPOINT must be a valid http(s) URL when provided');
  }

  const CV_SERVICE_URL = resolveRequiredSecretOrService(
    raw.CV_SERVICE_URL,
    'CV_SERVICE_URL',
    isProduction,
    errors,
    { requireUrl: true },
  );
  const AGENT_SERVICE_URL = resolveRequiredSecretOrService(
    raw.AGENT_SERVICE_URL,
    'AGENT_SERVICE_URL',
    isProduction,
    errors,
    { requireUrl: true },
  );
  const RAG_SERVICE_URL = resolveRequiredSecretOrService(
    raw.RAG_SERVICE_URL,
    'RAG_SERVICE_URL',
    isProduction,
    errors,
    { requireUrl: true },
  );

  const corsOrigins = raw.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProduction && corsOrigins.length === 0) {
    errors.push('CORS_ORIGINS must specify at least one allowed origin in production');
  }

  if (raw.ALERT_TEMP_MIN_C >= raw.ALERT_TEMP_MAX_C) {
    errors.push('ALERT_TEMP_MIN_C must be less than ALERT_TEMP_MAX_C');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }

  return {
    NODE_ENV: raw.NODE_ENV,
    PORT: raw.PORT,
    API_PREFIX: raw.API_PREFIX.replace(/\/+$/, ''),
    LOG_LEVEL: raw.NODE_ENV === 'test' && !source.TEST_LOG_LEVEL ? 'silent' : raw.LOG_LEVEL,
    CORS_ORIGINS: corsOrigins,

    DATABASE_URL,
    DB_POOL_MAX: raw.DB_POOL_MAX,
    DB_QUERY_TIMEOUT_MS: raw.DB_QUERY_TIMEOUT_MS,

    JWT_SECRET,
    JWT_EXPIRES_IN: raw.JWT_EXPIRES_IN,
    BCRYPT_SALT_ROUNDS: raw.BCRYPT_SALT_ROUNDS,

    AWS_REGION,
    AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY,
    S3_BUCKET,
    S3_ENDPOINT: S3_ENDPOINT === TESTING_PLACEHOLDER ? '' : S3_ENDPOINT,
    S3_FORCE_PATH_STYLE: raw.S3_FORCE_PATH_STYLE,
    S3_SIGNED_URL_TTL_SECONDS: raw.S3_SIGNED_URL_TTL_SECONDS,

    CV_SERVICE_URL,
    CV_SERVICE_TIMEOUT_MS: raw.CV_SERVICE_TIMEOUT_MS,
    AGENT_SERVICE_URL,
    AGENT_SERVICE_TIMEOUT_MS: raw.AGENT_SERVICE_TIMEOUT_MS,
    RAG_SERVICE_URL,
    RAG_SERVICE_TIMEOUT_MS: raw.RAG_SERVICE_TIMEOUT_MS,
    RAG_INGEST_TIMEOUT_MS: raw.RAG_INGEST_TIMEOUT_MS,

    WEATHER_PROVIDER: raw.WEATHER_PROVIDER,
    WEATHER_API_BASE_URL: raw.WEATHER_API_BASE_URL.replace(/\/+$/, ''),
    WEATHER_TIMEOUT_MS: raw.WEATHER_TIMEOUT_MS,

    MAX_IMAGE_SIZE_MB: raw.MAX_IMAGE_SIZE_MB,
    MAX_KB_DOC_SIZE_MB: raw.MAX_KB_DOC_SIZE_MB,
    CONFIDENCE_THRESHOLD: raw.CONFIDENCE_THRESHOLD,
    CHAT_HISTORY_LIMIT: raw.CHAT_HISTORY_LIMIT,

    RATE_LIMIT_WINDOW_MS: raw.RATE_LIMIT_WINDOW_MS,
    AUTH_RATE_LIMIT_MAX: raw.AUTH_RATE_LIMIT_MAX,
    SCAN_RATE_LIMIT_MAX: raw.SCAN_RATE_LIMIT_MAX,
    CHAT_RATE_LIMIT_MAX: raw.CHAT_RATE_LIMIT_MAX,

    ALERT_WINDOW_DAYS: raw.ALERT_WINDOW_DAYS,
    ALERT_SPIKE_MIN_COUNT: raw.ALERT_SPIKE_MIN_COUNT,
    ALERT_SPIKE_MULTIPLIER: raw.ALERT_SPIKE_MULTIPLIER,
    ALERT_HUMIDITY_PCT: raw.ALERT_HUMIDITY_PCT,
    ALERT_RAIN_PROB_PCT: raw.ALERT_RAIN_PROB_PCT,
    ALERT_TEMP_MIN_C: raw.ALERT_TEMP_MIN_C,
    ALERT_TEMP_MAX_C: raw.ALERT_TEMP_MAX_C,
  };
}

export const env: AppEnv = parseEnv(process.env);
