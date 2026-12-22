import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import {
  loginHandler,
  logoutHandler,
  meHandler,
  registerHandler,
} from '../controllers/auth.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import { loginBodySchema, registerBodySchema } from '../validators/auth.validator';

const router = Router();

const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});

router.post(
  '/register',
  authRateLimiter,
  validate({ body: registerBodySchema }),
  registerHandler,
);
router.post('/login', authRateLimiter, validate({ body: loginBodySchema }), loginHandler);
router.get('/me', authenticate, meHandler);
router.post('/logout', authenticate, logoutHandler);

export default router;
