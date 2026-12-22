import { z } from 'zod';
import { paginationQuerySchema, PLANTING_STAGES, uuidSchema } from './common.validator';

export const farmIdParamSchema = z.object({
  farmId: uuidSchema,
});

export const createFarmBodySchema = z
  .object({
    farm_name: z.string().trim().min(2).max(120),
    region: z.string().trim().min(2).max(100).toLowerCase(),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    crop_type: z.string().trim().min(2).max(60).toLowerCase(),
    planting_stage: z.enum(PLANTING_STAGES).nullable().optional(),
  })
  .strict();

export const updateFarmBodySchema = z
  .object({
    farm_name: z.string().trim().min(2).max(120).optional(),
    region: z.string().trim().min(2).max(100).toLowerCase().optional(),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    crop_type: z.string().trim().min(2).max(60).toLowerCase().optional(),
    planting_stage: z.enum(PLANTING_STAGES).nullable().optional(),
  })
  .strict()
  .refine((obj) => Object.values(obj).some((v) => v !== undefined), {
    message: 'At least one farm field must be provided for update',
  });

export const listFarmsQuerySchema = paginationQuerySchema.extend({
  region: z.string().trim().min(1).max(100).toLowerCase().optional(),
  crop_type: z.string().trim().min(1).max(60).toLowerCase().optional(),
});

export type CreateFarmBody = z.infer<typeof createFarmBodySchema>;
export type UpdateFarmBody = z.infer<typeof updateFarmBodySchema>;
export type ListFarmsQuery = z.infer<typeof listFarmsQuerySchema>;
