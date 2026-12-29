import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/auth.middleware';
import { validate } from '../middlewares/validate.middleware';
import * as awsAiService from '../services/aws-ai.service';

const translateBodySchema = z.object({
  text: z.string().trim().min(1).max(9500),
  target_language: z.string().trim().min(2).max(10).default('am'),
  source_language: z.string().trim().min(2).max(10).default('auto'),
});

const router = Router();

router.get('/languages', (_req: Request, res: Response) => {
  res.json({
    provider: 'amazon-translate',
    languages: awsAiService.SUPPORTED_LANGUAGES,
  });
});

router.use(authenticate);

router.post(
  '/translate',
  validate({ body: translateBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await awsAiService.translateText({
        text: req.body.text,
        sourceLanguage: req.body.source_language,
        targetLanguage: req.body.target_language,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
