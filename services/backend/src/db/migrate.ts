import fs from 'node:fs/promises';
import path from 'node:path';
import { closePool, getPool, withTransaction } from './pool';
import { logger } from '../utils/logger.util';

async function runMigrations(): Promise<void> {
  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const migrationsDir = path.join(__dirname, 'migrations');
  const entries = await fs.readdir(migrationsDir);
  const sqlFiles = entries.filter((f) => f.endsWith('.sql')).sort();

  for (const filename of sqlFiles) {
    const existing = await pool.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations WHERE filename = $1',
      [filename],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      logger.info({ filename }, 'Skipping already-applied migration');
      continue;
    }

    const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
    });
    logger.info({ filename }, 'Applied migration');
  }
}

runMigrations()
  .then(async () => {
    logger.info('All migrations complete');
    await closePool();
  })
  .catch(async (err) => {
    logger.error({ err }, 'Migration failed');
    await closePool().catch(() => undefined);
    process.exit(1);
  });
