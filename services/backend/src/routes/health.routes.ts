import { Router } from 'express';
import { livenessHandler, readinessHandler } from '../controllers/health.controller';

const router = Router();

router.get('/live', livenessHandler);
router.get('/ready', readinessHandler);

export default router;
