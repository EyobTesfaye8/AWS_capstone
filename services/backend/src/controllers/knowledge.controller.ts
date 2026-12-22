import type { Request, Response } from 'express';
import * as ragClient from '../services/rag-client.service';
import { BadRequestError } from '../utils/errors.util';
import type {
  DocumentIdParam,
  IngestDocumentBody,
  SearchProtocolsQuery,
  UpdateDocumentBody,
} from '../validators/knowledge.validator';

export async function searchProtocolsHandler(req: Request, res: Response): Promise<void> {
  const query = req.validated!.query as SearchProtocolsQuery;
  const result = await ragClient.searchProtocols(query, req.requestId);
  res.status(200).json({ data: result });
}

export async function ingestDocumentHandler(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    throw new BadRequestError('Document file is required (field name: file)', 'DOCUMENT_REQUIRED');
  }

  const body = req.validated!.body as IngestDocumentBody;
  const result = await ragClient.ingestDocument(
    {
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      metadata: body,
    },
    req.requestId,
  );
  res.status(201).json({ data: result });
}

export async function updateDocumentHandler(req: Request, res: Response): Promise<void> {
  const { documentId } = req.validated!.params as DocumentIdParam;
  const body = req.validated!.body as UpdateDocumentBody;

  const hasMetadata = Object.values(body).some((value) => value !== undefined && value !== '');
  if (!req.file && !hasMetadata) {
    throw new BadRequestError(
      'At least one metadata field or a replacement document file is required',
      'BAD_REQUEST',
    );
  }

  const result = await ragClient.updateDocument(
    documentId,
    {
      ...(req.file
        ? {
            buffer: req.file.buffer,
            filename: req.file.originalname,
            mimeType: req.file.mimetype,
          }
        : {}),
      metadata: body,
    },
    req.requestId,
  );
  res.status(200).json({ data: result });
}
