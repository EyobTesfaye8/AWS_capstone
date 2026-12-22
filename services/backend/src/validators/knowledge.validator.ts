import { z } from 'zod';

export const searchProtocolsQuerySchema = z.object({
  q: z.string().trim().min(1).max(300).optional(),
  crop: z.string().trim().min(1).max(60).optional(),
  condition: z.string().trim().min(1).max(120).optional(),
  growth_stage: z.string().trim().min(1).max(60).optional(),
  top_k: z.coerce.number().int().min(1).max(20).default(5),
});

export const documentIdParamSchema = z.object({
  documentId: z.string().trim().min(1).max(120),
});

export const ingestDocumentBodySchema = z.object({
  source_title: z.string().trim().min(2).max(255),
  source_url: z.string().trim().url().optional(),
  crop: z.string().trim().max(60).optional(),
  condition: z.string().trim().max(120).optional(),
  growth_stage: z.string().trim().max(60).optional(),
});

export const updateDocumentBodySchema = z.object({
  source_title: z.string().trim().min(2).max(255).optional(),
  source_url: z.string().trim().url().optional(),
  crop: z.string().trim().max(60).optional(),
  condition: z.string().trim().max(120).optional(),
  growth_stage: z.string().trim().max(60).optional(),
});

export type SearchProtocolsQuery = z.infer<typeof searchProtocolsQuerySchema>;
export type DocumentIdParam = z.infer<typeof documentIdParamSchema>;
export type IngestDocumentBody = z.infer<typeof ingestDocumentBodySchema>;
export type UpdateDocumentBody = z.infer<typeof updateDocumentBodySchema>;
