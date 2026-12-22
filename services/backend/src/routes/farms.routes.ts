import { Router } from 'express';
import {
  createFarmHandler,
  deleteFarmHandler,
  getFarmHandler,
  listFarmsHandler,
  updateFarmHandler,
} from '../controllers/farm.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  createFarmBodySchema,
  farmIdParamSchema,
  listFarmsQuerySchema,
  updateFarmBodySchema,
} from '../validators/farm.validator';

const router = Router();

router.use(authenticate, authorize('farmer'));

router.post('/', validate({ body: createFarmBodySchema }), createFarmHandler);
router.get('/', validate({ query: listFarmsQuerySchema }), listFarmsHandler);
router.get('/:farmId', validate({ params: farmIdParamSchema }), getFarmHandler);
router.patch(
  '/:farmId',
  validate({ params: farmIdParamSchema, body: updateFarmBodySchema }),
  updateFarmHandler,
);
router.delete('/:farmId', validate({ params: farmIdParamSchema }), deleteFarmHandler);

export default router;
