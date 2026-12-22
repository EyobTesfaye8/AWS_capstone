import { Router } from 'express';
import {
  createUserHandler,
  deleteUserHandler,
  getUserHandler,
  listUsersHandler,
  updateUserHandler,
} from '../controllers/user.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  updateUserBodySchema,
  userIdParamSchema,
} from '../validators/user.validator';

const router = Router();

router.use(authenticate, authorize('admin'));

router.get('/', validate({ query: listUsersQuerySchema }), listUsersHandler);
router.post('/', validate({ body: createUserBodySchema }), createUserHandler);
router.get('/:userId', validate({ params: userIdParamSchema }), getUserHandler);
router.patch(
  '/:userId',
  validate({ params: userIdParamSchema, body: updateUserBodySchema }),
  updateUserHandler,
);
router.delete('/:userId', validate({ params: userIdParamSchema }), deleteUserHandler);

export default router;
