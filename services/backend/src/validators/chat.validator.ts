import { z } from 'zod';
import { paginationQuerySchema } from './common.validator';

export const sendChatBodySchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
  })
  .strict();

export const listChatQuerySchema = paginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type SendChatBody = z.infer<typeof sendChatBodySchema>;
export type ListChatQuery = z.infer<typeof listChatQuerySchema>;
