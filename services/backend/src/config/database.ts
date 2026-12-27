import type { ConnectionOptions } from 'node:tls';
import { env, isTestingValue } from './env';

const MANAGED_TLS_HOST_SUFFIXES = [
  '.render.com',
  '.rds.amazonaws.com',
  '.neon.tech',
  '.supabase.co',
  '.supabase.com',
  '.railway.app',
];

export function resolveDatabaseSsl(connectionString: string): ConnectionOptions | undefined {
  if (isTestingValue(connectionString)) return undefined;
  try {
    const parsed = new URL(connectionString);
    const sslmode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslmode === 'disable') return undefined;
    if (sslmode === 'require' || sslmode === 'verify-ca' || sslmode === 'verify-full') {
      return { rejectUnauthorized: true };
    }
    const host = parsed.hostname.toLowerCase();
    if (MANAGED_TLS_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
      return { rejectUnauthorized: true };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export const databaseConfig = {
  connectionString: env.DATABASE_URL,
  isConfigured: !isTestingValue(env.DATABASE_URL),
  ssl: resolveDatabaseSsl(env.DATABASE_URL),
  max: env.DB_POOL_MAX,
  queryTimeoutMs: env.DB_QUERY_TIMEOUT_MS,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
} as const;
