import type { Request, Response, NextFunction, RequestHandler } from 'express';
import multer from 'multer';
import { env } from '../config/env';
import { UnsupportedMediaTypeError } from '../utils/errors.util';

const JPEG_MAGIC = [0xff, 0xd8, 0xff];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type DetectedImageFormat = 'jpeg' | 'png';

export function detectImageFormatByMagicBytes(buffer: Buffer): DetectedImageFormat | null {
  if (buffer.length >= 3 && JPEG_MAGIC.every((b, idx) => buffer[idx] === b)) {
    return 'jpeg';
  }
  if (buffer.length >= 8 && PNG_MAGIC.every((b, idx) => buffer[idx] === b)) {
    return 'png';
  }
  return null;
}

const imageMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_IMAGE_SIZE_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'image/jpeg' || file.mimetype === 'image/png') {
      cb(null, true);
      return;
    }
    cb(
      new UnsupportedMediaTypeError(
        'Only JPEG and PNG crop images are supported',
        'UNSUPPORTED_IMAGE_TYPE',
      ),
    );
  },
});

export const uploadCropImage: RequestHandler = imageMulter.single('image');

export function verifyUploadedImageMagicBytes(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (!req.file) {
    next();
    return;
  }

  const detected = detectImageFormatByMagicBytes(req.file.buffer);
  const expected: DetectedImageFormat | null =
    req.file.mimetype === 'image/jpeg'
      ? 'jpeg'
      : req.file.mimetype === 'image/png'
        ? 'png'
        : null;

  if (!detected || detected !== expected) {
    next(
      new UnsupportedMediaTypeError(
        'Image content does not match a valid JPEG or PNG file',
        'UNSUPPORTED_IMAGE_TYPE',
      ),
    );
    return;
  }

  next();
}

const ALLOWED_KB_MIMES = new Set(['application/pdf', 'text/plain', 'text/markdown']);

const kbDocMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_KB_DOC_SIZE_MB * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_KB_MIMES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(
      new UnsupportedMediaTypeError(
        'Only PDF, TXT, and Markdown documents are supported',
        'UNSUPPORTED_DOCUMENT_TYPE',
      ),
    );
  },
});

export const uploadKnowledgeDocument: RequestHandler = kbDocMulter.single('file');
