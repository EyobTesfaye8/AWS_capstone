import { env, isTestingValue } from './env';

export const databaseConfig = {
  connectionString: env.DATABASE_URL,
  isConfigured: !isTestingValue(env.DATABASE_URL),
  max: env.DB_POOL_MAX,
  queryTimeoutMs: env.DB_QUERY_TIMEOUT_MS,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
} as const;
