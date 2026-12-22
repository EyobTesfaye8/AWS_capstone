import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ingestDocumentHandler,
  searchProtocolsHandler,
  updateDocumentHandler,
} from '../../src/controllers/knowledge.controller';
import * as ragClient from '../../src/services/rag-client.service';
import { BadRequestError } from '../../src/utils/errors.util';
import {
  documentIdParamSchema,
  ingestDocumentBodySchema,
  searchProtocolsQuerySchema,
  updateDocumentBodySchema,
} from '../../src/validators/knowledge.validator';

vi.mock('../../src/services/rag-client.service', () => ({
  searchProtocols: vi.fn(),
  ingestDocument: vi.fn(),
  updateDocument: vi.fn(),
}));

const mockedRagClient = vi.mocked(ragClient);

function createMockResponse(): {
  res: Response;
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  return {
    res: { status, json } as unknown as Response,
    status,
    json,
  };
}

function createSampleFile(overrides?: Partial<Express.Multer.File>): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'tomato-blight-guide.pdf',
    encoding: '7bit',
    mimetype: 'application/pdf',
    size: 1024,
    buffer: Buffer.from('%PDF-1.4 sample'),
    destination: '',
    filename: '',
    path: '',
    stream: undefined as never,
    ...overrides,
  };
}

describe('knowledge validators', () => {
  it('defaults top_k to 5 and enforces bounds 1..20', () => {
    const parsedDefault = searchProtocolsQuerySchema.parse({ q: 'early blight' });
    expect(parsedDefault).toEqual({ q: 'early blight', top_k: 5 });

    const parsedCoerced = searchProtocolsQuerySchema.parse({ top_k: '12', crop: 'tomato' });
    expect(parsedCoerced).toEqual({ top_k: 12, crop: 'tomato' });

    expect(searchProtocolsQuerySchema.safeParse({ top_k: 0 }).success).toBe(false);
    expect(searchProtocolsQuerySchema.safeParse({ top_k: 21 }).success).toBe(false);
  });

  it('validates documentId, ingest body, and allows empty update body for file replacement', () => {
    expect(documentIdParamSchema.parse({ documentId: ' doc-123 ' })).toEqual({
      documentId: 'doc-123',
    });
    expect(documentIdParamSchema.safeParse({ documentId: '   ' }).success).toBe(false);

    expect(
      ingestDocumentBodySchema.safeParse({
        source_title: 'FAO Tomato Guide',
        source_url: 'https://example.org/fao-tomato.pdf',
        crop: 'tomato',
      }).success,
    ).toBe(true);
    expect(ingestDocumentBodySchema.safeParse({ crop: 'tomato' }).success).toBe(false);
    expect(
      ingestDocumentBodySchema.safeParse({ source_title: 'Bad URL', source_url: 'not-a-url' })
        .success,
    ).toBe(false);

    expect(updateDocumentBodySchema.safeParse({}).success).toBe(true);
  });
});

describe('knowledge controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('proxies protocol search to ragClient and returns 200 { data }', async () => {
    const mockResults = {
      items: [{ source_title: 'FAO Early Blight Guide', score: 0.91 }],
    };
    mockedRagClient.searchProtocols.mockResolvedValue(mockResults);

    const req = {
      requestId: 'req-search-1',
      validated: {
        query: {
          q: 'early blight',
          crop: 'tomato',
          top_k: 5,
        },
      },
    } as unknown as Request;
    const { res, status, json } = createMockResponse();

    await searchProtocolsHandler(req, res);

    expect(mockedRagClient.searchProtocols).toHaveBeenCalledWith(
      { q: 'early blight', crop: 'tomato', top_k: 5 },
      'req-search-1',
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ data: mockResults });
  });

  it('throws 400 DOCUMENT_REQUIRED when ingesting without a file', async () => {
    const req = {
      requestId: 'req-ingest-missing',
      file: undefined,
      validated: {
        body: { source_title: 'FAO Tomato Guide' },
      },
    } as unknown as Request;
    const { res } = createMockResponse();

    await expect(ingestDocumentHandler(req, res)).rejects.toMatchObject({
      statusCode: 400,
      code: 'DOCUMENT_REQUIRED',
      message: 'Document file is required (field name: file)',
    });
    expect(mockedRagClient.ingestDocument).not.toHaveBeenCalled();
  });

  it('proxies document ingestion with file and metadata and returns 201 { data }', async () => {
    const file = createSampleFile();
    const ingestResult = { document_id: 'doc-1', status: 'ingested' };
    mockedRagClient.ingestDocument.mockResolvedValue(ingestResult);

    const req = {
      requestId: 'req-ingest-1',
      file,
      validated: {
        body: {
          source_title: 'FAO Tomato Guide',
          source_url: 'https://example.org/guide.pdf',
          crop: 'tomato',
        },
      },
    } as unknown as Request;
    const { res, status, json } = createMockResponse();

    await ingestDocumentHandler(req, res);

    expect(mockedRagClient.ingestDocument).toHaveBeenCalledWith(
      {
        buffer: file.buffer,
        filename: file.originalname,
        mimeType: file.mimetype,
        metadata: {
          source_title: 'FAO Tomato Guide',
          source_url: 'https://example.org/guide.pdf',
          crop: 'tomato',
        },
      },
      'req-ingest-1',
    );
    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith({ data: ingestResult });
  });

  it('throws 400 BadRequestError when updating with empty body and no file', async () => {
    const req = {
      requestId: 'req-update-empty',
      file: undefined,
      validated: {
        params: { documentId: 'doc-42' },
        body: {},
      },
    } as unknown as Request;
    const { res } = createMockResponse();

    let thrown: unknown;
    try {
      await updateDocumentHandler(req, res);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(BadRequestError);
    expect((thrown as BadRequestError).statusCode).toBe(400);
    expect(mockedRagClient.updateDocument).not.toHaveBeenCalled();
  });

  it('proxies metadata-only document update and returns 200 { data }', async () => {
    const updateResult = { document_id: 'doc-42', updated: true };
    mockedRagClient.updateDocument.mockResolvedValue(updateResult);

    const req = {
      requestId: 'req-update-meta',
      file: undefined,
      validated: {
        params: { documentId: 'doc-42' },
        body: {
          condition: 'early_blight',
          growth_stage: 'flowering',
        },
      },
    } as unknown as Request;
    const { res, status, json } = createMockResponse();

    await updateDocumentHandler(req, res);

    expect(mockedRagClient.updateDocument).toHaveBeenCalledWith(
      'doc-42',
      {
        metadata: {
          condition: 'early_blight',
          growth_stage: 'flowering',
        },
      },
      'req-update-meta',
    );
    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ data: updateResult });
  });
});
