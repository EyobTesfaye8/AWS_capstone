import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import {
  createScanHandler,
  getScanHandler,
  listAllUserScansHandler,
  listFarmScansHandler,
} from '../controllers/scan.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import {
  uploadCropImage,
  verifyUploadedImageMagicBytes,
} from '../middlewares/upload.middleware';
import { validate } from '../middlewares/validate.middleware';
import { farmIdParamSchema } from '../validators/farm.validator';
import {
  createScanBodySchema,
  listScansQuerySchema,
  scanIdParamSchema,
} from '../validators/scan.validator';

const scanRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.SCAN_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many scan requests. Please try again later.',
    },
  },
});

const router = Router();
router.use(authenticate, authorize('farmer'));
router.get('/', validate({ query: listScansQuerySchema }), listAllUserScansHandler);
router.get('/:scanId', validate({ params: scanIdParamSchema }), getScanHandler);

export const farmScansRouter = Router({ mergeParams: true });
farmScansRouter.use(authenticate, authorize('farmer'));
farmScansRouter.post(
  '/',
  scanRateLimiter,
  uploadCropImage,
  verifyUploadedImageMagicBytes,
  validate({ params: farmIdParamSchema, body: createScanBodySchema }),
  createScanHandler,
);
farmScansRouter.get(
  '/',
  validate({ params: farmIdParamSchema, query: listScansQuerySchema }),
  listFarmScansHandler,
);

export default router;
