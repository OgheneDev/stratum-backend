// ─── Blueprint config shapes ──────────────────────────────────────────────────
// These live in application-layer types, not the DB schema, because they
// describe the structure of the JSONB `config` column contents.

export interface FieldSchema {
  type: "string" | "number" | "boolean" | "object" | "array";
  required?: boolean;
}

export interface TransitionRule {
  from_state: string;
  to_state: string;
  allowed_roles: string[];
  payload_schema: Record<string, FieldSchema>;
}

export interface BlueprintConfig {
  entity_types: string[];
  transitions: TransitionRule[];
}

// ─── Auth / JWT ───────────────────────────────────────────────────────────────

export interface JwtPayload {
  sub: string; // actor ID
  tenant_id: string;
  role: string;
  iat?: number;
  exp?: number;
}

export interface AuthContext {
  actor_id: string;
  tenant_id: string;
  role: string;
}

// ─── WebSocket event payloads ─────────────────────────────────────────────────

export interface WsEntityUpdatedPayload {
  entity_id: string;
  tenant_id: string;
  entity_type: string;
  old_state: string;
  new_state: string;
  version: number;
  attributes: Record<string, unknown>;
  actor_id: string;
  actor_role: string;
  timestamp: string;
}

export interface WsMutationCollisionPayload {
  entity_id: string;
  stale_version: number;
  message: string;
}

// ─── Express augmentation ─────────────────────────────────────────────────────

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
