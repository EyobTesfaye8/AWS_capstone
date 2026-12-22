import { z } from 'zod';
import { paginationQuerySchema, USER_ROLES, uuidSchema } from './common.validator';

export const userIdParamSchema = z.object({
  userId: uuidSchema,
});

export const listUsersQuerySchema = paginationQuerySchema.extend({
  role: z.enum(USER_ROLES).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const createUserBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255).toLowerCase(),
    password: z.string().min(8).max(128),
    role: z.enum(USER_ROLES),
  })
  .strict();

export const updateUserBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    role: z.enum(USER_ROLES).optional(),
  })
  .strict()
  .refine((obj) => obj.name !== undefined || obj.role !== undefined, {
    message: 'At least one field (name or role) must be provided',
  });

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserBody = z.infer<typeof createUserBodySchema>;
export type UpdateUserBody = z.infer<typeof updateUserBodySchema>;
