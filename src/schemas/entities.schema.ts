import {z} from "zod"

export const createEntitySchema = z.object({
  entity_type: z.string().min(1),
  initial_state: z.string().min(1),
  attributes: z.record(z.string(), z.unknown()).optional().default({}),
});

export const mutateEntitySchema = z.object({
  from_state: z.string().min(1),
  to_state: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).default({}),
  version: z.number().int().positive(),
});