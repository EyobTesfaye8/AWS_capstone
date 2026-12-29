import { Router } from 'express';
import analyticsRouter from './analytics.routes';
import authRouter from './auth.routes';
import chatRouter from './chat.routes';
import farmsRouter from './farms.routes';
import knowledgeRouter from './knowledge.routes';
import localizeRouter from './localize.routes';
import scansRouter, { farmScansRouter } from './scans.routes';
import triageRouter from './triage.routes';
import usersRouter from './users.routes';

const apiRouter = Router();

apiRouter.use('/auth', authRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/farms/:farmId/scans', farmScansRouter);
apiRouter.use('/farms', farmsRouter);
apiRouter.use('/scans/:scanId/chat', chatRouter);
apiRouter.use('/scans', scansRouter);
apiRouter.use('/triage', triageRouter);
apiRouter.use('/analytics', analyticsRouter);
apiRouter.use('/knowledge', knowledgeRouter);
apiRouter.use('/localize', localizeRouter);

export default apiRouter;
