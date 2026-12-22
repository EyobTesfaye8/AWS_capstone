import { Router } from 'express';
import {
  ingestDocumentHandler,
  searchProtocolsHandler,
  updateDocumentHandler,
} from '../controllers/knowledge.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { authorize } from '../middlewares/rbac.middleware';
import { uploadKnowledgeDocument } from '../middlewares/upload.middleware';
import { validate } from '../middlewares/validate.middleware';
import {
  documentIdParamSchema,
  ingestDocumentBodySchema,
  searchProtocolsQuerySchema,
  updateDocumentBodySchema,
} from '../validators/knowledge.validator';

const router = Router();

router.use(authenticate);

router.get(
  '/protocols',
  authorize('agronomist', 'admin'),
  validate({ query: searchProtocolsQuerySchema }),
  searchProtocolsHandler,
);

router.post(
  '/documents',
  authorize('admin'),
  uploadKnowledgeDocument,
  validate({ body: ingestDocumentBodySchema }),
  ingestDocumentHandler,
);

router.put(
  '/documents/:documentId',
  authorize('admin'),
  uploadKnowledgeDocument,
  validate({ params: documentIdParamSchema, body: updateDocumentBodySchema }),
  updateDocumentHandler,
);

export default router;
