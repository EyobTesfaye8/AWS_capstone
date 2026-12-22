import { Router } from 'express';
import {
  getTriageCaseHandler,
  listTriageHandler,
  submitReviewHandler,
} from '../controllers/triage.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  listTriageQuerySchema,
  submitReviewBodySchema,
  triageScanIdParamSchema,
} from '../validators/triage.validator';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  authorize('agronomist', 'admin'),
  validate({ query: listTriageQuerySchema }),
  listTriageHandler,
);
router.get(
  '/:scanId',
  authorize('agronomist', 'admin'),
  validate({ params: triageScanIdParamSchema }),
  getTriageCaseHandler,
);
router.post(
  '/:scanId/reviews',
  authorize('agronomist'),
  validate({ params: triageScanIdParamSchema, body: submitReviewBodySchema }),
  submitReviewHandler,
);

export default router;
