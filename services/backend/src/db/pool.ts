import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { databaseConfig } from '../config/database';
import { ServiceUnavailableError } from '../utils/errors.util';
import { logger } from '../utils/logger.util';

let poolInstance: Pool | null = null;

export function getPool(): Pool {
  if (!databaseConfig.isConfigured) {
    throw new ServiceUnavailableError(
      'Database URL is not configured (using "testing" placeholder)',
      'DB_NOT_CONFIGURED',
    );
  }

  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: databaseConfig.connectionString,
      ssl: databaseConfig.ssl,
      max: databaseConfig.max,
      idleTimeoutMillis: databaseConfig.idleTimeoutMillis,
      connectionTimeoutMillis: databaseConfig.connectionTimeoutMillis,
      statement_timeout: databaseConfig.queryTimeoutMs,
    });

    poolInstance.on('error', (err) => {
      logger.error({ err }, 'Unexpected PostgreSQL pool error');
    });
  }

  return poolInstance;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error({ err: rollbackErr }, 'Failed to rollback PostgreSQL transaction');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth(): Promise<'up' | 'down' | 'not_configured'> {
  if (!databaseConfig.isConfigured) {
    return 'not_configured';
  }
  try {
    await getPool().query({ text: 'SELECT 1' });
    return 'up';
  } catch (err) {
    logger.warn({ err }, 'Database readiness check failed');
    return 'down';
  }
}

export async function closePool(): Promise<void> {
  if (!poolInstance) return;
  const active = poolInstance;
  poolInstance = null;
  await active.end();
}
