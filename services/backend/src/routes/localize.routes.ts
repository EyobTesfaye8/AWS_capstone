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

const speakBodySchema = z.object({
  text: z.string().trim().min(1).max(2900),
  language: z.string().trim().min(2).max(10).default('en'),
});

const router = Router();

router.get('/languages', (_req: Request, res: Response) => {
  res.json({
    provider: 'amazon-translate + amazon-polly',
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

router.post(
  '/speak',
  validate({ body: speakBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { audioBuffer, contentType, voiceId } = await awsAiService.synthesizeSpeech({
        text: req.body.text,
        language: req.body.language,
      });
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Polly-Voice', voiceId);
      res.send(audioBuffer);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
