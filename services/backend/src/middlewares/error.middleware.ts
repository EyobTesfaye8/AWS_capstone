import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { env } from '../config/env';
import { AppError, NotFoundError, PayloadTooLargeError } from '../utils/errors.util';
import { logger } from '../utils/logger.util';

interface PgError {
  code?: string;
  detail?: string;
  constraint?: string;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? (typeof req.id === 'string' ? req.id : undefined);

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const appErr = new PayloadTooLargeError(
        'Uploaded file exceeds the maximum allowed size',
        'FILE_TOO_LARGE',
      );
      res.status(appErr.statusCode).json({
        error: {
          code: appErr.code,
          message: appErr.message,
          request_id: requestId,
        },
      });
      return;
    }
    res.status(400).json({
      error: {
        code: 'UPLOAD_ERROR',
        message: err.message,
        request_id: requestId,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId, path: req.originalUrl }, 'Operational server error');
    } else {
      logger.warn({ code: err.code, statusCode: err.statusCode, requestId }, err.message);
    }

    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        request_id: requestId,
      },
    });
    return;
  }

  // Handle malformed JSON bodies raised by express.json()
  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: unknown }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
        request_id: requestId,
      },
    });
    return;
  }

  // Defensive mapping for common PostgreSQL constraint codes
  const pgErr = err as PgError;
  if (pgErr?.code === '22P02') {
    res.status(400).json({
      error: {
        code: 'INVALID_IDENTIFIER',
        message: 'Invalid identifier format',
        request_id: requestId,
      },
    });
    return;
  }
  if (pgErr?.code === '23505') {
    res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'A record with the same unique value already exists',
        request_id: requestId,
      },
    });
    return;
  }

  logger.error({ err, requestId, path: req.originalUrl }, 'Unhandled error');

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: env.NODE_ENV === 'production' ? 'Internal server error' : String(err),
      request_id: requestId,
    },
  });
}
