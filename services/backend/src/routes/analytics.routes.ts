import { Router } from 'express';
import {
  getDiseaseFrequencyHandler,
  getOutbreakTrendsHandler,
  getRegionSummariesHandler,
  getRiskAlertsHandler,
  getSystemMetricsHandler,
} from '../controllers/analytics.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  diseaseFrequencyQuerySchema,
  regionsQuerySchema,
  riskAlertsQuerySchema,
  trendsQuerySchema,
} from '../validators/analytics.validator';

const router = Router();

router.use(authenticate);

router.get(
  '/disease-frequency',
  authorize('agronomist', 'admin'),
  validate({ query: diseaseFrequencyQuerySchema }),
  getDiseaseFrequencyHandler,
);

router.get(
  '/trends',
  authorize('agronomist', 'admin'),
  validate({ query: trendsQuerySchema }),
  getOutbreakTrendsHandler,
);

router.get(
  '/regions',
  authorize('agronomist', 'admin'),
  validate({ query: regionsQuerySchema }),
  getRegionSummariesHandler,
);

router.get(
  '/risk-alerts',
  authorize('agronomist', 'admin'),
  validate({ query: riskAlertsQuerySchema }),
  getRiskAlertsHandler,
);

router.get('/system-metrics', authorize('admin'), getSystemMetricsHandler);

export default router;
