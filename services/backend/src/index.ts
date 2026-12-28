import type { Server } from 'node:http';
import { app } from './app';
import { env } from './config/env';
import { s3Config } from './config/s3';
import { checkDatabaseHealth, closePool } from './db/pool';
import { logger } from './utils/logger.util';

async function bootstrap(): Promise<void> {
  const dbStatus = await checkDatabaseHealth();
  if (dbStatus === 'not_configured') {
    logger.warn(
      'DATABASE_URL is not configured (using "testing" placeholder). DB-backed endpoints will return 503 until configured.',
    );
  } else if (dbStatus === 'down') {
    logger.warn('PostgreSQL is unreachable at startup; continuing to boot (readiness will report 503).');
  } else {
    logger.info('PostgreSQL connection verified');
  }

  if (s3Config.isConfigured) {
    logger.info(
      { storageProvider: s3Config.provider, bucket: s3Config.bucket, region: s3Config.region },
      'Object storage configured',
    );
  } else {
    logger.warn(
      'No AWS S3 or Cloudflare R2 storage configured (using "testing" placeholder). Image uploads will return 503 until configured.',
    );
  }

  const server: Server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, apiPrefix: env.API_PREFIX, env: env.NODE_ENV },
      'Backend HTTP server listening',
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Received shutdown signal; closing server');

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, 'Error closing HTTP server');
      }
      try {
        await closePool();
        logger.info('PostgreSQL pool closed');
      } catch (poolErr) {
        logger.error({ err: poolErr }, 'Error closing PostgreSQL pool');
      }
      clearTimeout(forceTimer);
      process.exit(closeErr ? 1 : 0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
  });

  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception; shutting down');
    shutdown('uncaughtException');
  });
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to bootstrap backend server');
  process.exit(1);
});
