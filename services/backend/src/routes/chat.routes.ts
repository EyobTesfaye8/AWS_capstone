import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import {
  listChatMessagesHandler,
  sendChatMessageHandler,
} from '../controllers/chat.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { validate } from '../middlewares/validate.middleware';
import { listChatQuerySchema, sendChatBodySchema } from '../validators/chat.validator';
import { scanIdParamSchema } from '../validators/scan.validator';

const chatRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.CHAT_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many chat messages. Please try again later.',
    },
  },
});

const router = Router({ mergeParams: true });
router.use(authenticate, authorize('farmer'));
router.get(
  '/',
  validate({ params: scanIdParamSchema, query: listChatQuerySchema }),
  listChatMessagesHandler,
);
router.post(
  '/',
  chatRateLimiter,
  validate({ params: scanIdParamSchema, body: sendChatBodySchema }),
  sendChatMessageHandler,
);

export default router;
