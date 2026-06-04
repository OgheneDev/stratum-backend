import { z } from "zod";

const fieldSchemaZ = z.object({
  type: z.enum(["string", "number", "boolean", "object", "array"]),
  required: z.boolean().optional(),
});

const transitionRuleZ = z.object({
  from_state: z.string().min(1),
  to_state: z.string().min(1),
  allowed_roles: z.array(z.string().min(1)).min(1),
  payload_schema: z.record(z.string(), fieldSchemaZ),
});

export const blueprintConfigSchema = z.object({
  entity_types: z.array(z.string().min(1)).min(1),
  transitions: z.array(transitionRuleZ).min(1),
});
