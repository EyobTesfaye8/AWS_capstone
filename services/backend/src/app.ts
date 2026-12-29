import crypto from 'node:crypto';
import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import healthRouter from './routes/health.routes';
import apiRouter from './routes/index';
import { logger } from './utils/logger.util';

export function createApp(): Application {
  const app = express();

  // Behind Nginx / ALB reverse proxy in AWS deployment
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server / curl / mobile native requests without Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        // When CORS_ORIGINS is empty, allow all origins (restrict anytime by setting CORS_ORIGINS)
        if (env.CORS_ORIGINS.length === 0) {
          callback(null, true);
          return;
        }
        if (env.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && incoming.trim().length > 0 && incoming.length <= 128
            ? incoming.trim()
            : crypto.randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  // Mirror pino-http request ID onto req.requestId for controllers/error handler
  app.use((req, _res, next) => {
    if (typeof req.id === 'string') {
      req.requestId = req.id;
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use('/health', healthRouter);
  app.use(env.API_PREFIX, apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
