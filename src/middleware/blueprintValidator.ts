/**
 * Blueprint Validation Middleware — Phase 2
 *
 * Checks the request against the tenant's latest blueprint before any entity write.
 * Enforces:
 *   1. Blueprint exists for the tenant
 *   2. Transition (from → to) is defined in the matrix
 *   3. Actor's role is in allowed_roles for that transition
 *   4. Payload fields match the declared types in payload_schema
 */
import { Request, Response, NextFunction } from "express";
import { findLatestBlueprint } from "../modules/blueprints/blueprints.service";
import { AppError } from "./errorHandler.middleware";
import type { BlueprintConfig, FieldSchema, TransitionRule } from "../types";

function jsTypeMatches(value: unknown, expected: FieldSchema["type"]): boolean {
  switch (expected) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number";
    case "boolean":
      return typeof value === "boolean";
    case "object":
      return (
        typeof value === "object" && value !== null && !Array.isArray(value)
      );
    case "array":
      return Array.isArray(value);
  }
}

export async function blueprintValidator(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.auth) throw new AppError(401, "UNAUTHENTICATED", "No auth context");

  const { tenant_id, role } = req.auth;
  const { from_state, to_state, payload } = req.body as {
    from_state: string;
    to_state: string;
    payload: Record<string, unknown>;
  };

  // 1. Fetch the latest blueprint
  const blueprint = await findLatestBlueprint(tenant_id);
  if (!blueprint) {
    throw new AppError(
      422,
      "NO_BLUEPRINT",
      "No active workflow blueprint found for this tenant. Upload one first.",
    );
  }

  const config = blueprint.config as BlueprintConfig;

  // 2. Transition exists?
  const rule: TransitionRule | undefined = config.transitions.find(
    (t) => t.from_state === from_state && t.to_state === to_state,
  );
  if (!rule) {
    throw new AppError(
      422,
      "INVALID_TRANSITION",
      `Transition from "${from_state}" to "${to_state}" is not defined in your blueprint.`,
    );
  }

  // 3. RBAC
  if (!rule.allowed_roles.includes(role)) {
    throw new AppError(
      403,
      "FORBIDDEN_TRANSITION",
      `Role "${role}" is not permitted to perform this transition.`,
      { allowed_roles: rule.allowed_roles },
    );
  }

  // 4. Payload schema enforcement
  const typeErrors: Array<{
    field: string;
    expected: string;
    received: string;
  }> = [];

  for (const [field, fieldSchema] of Object.entries(rule.payload_schema)) {
    const value = payload?.[field];

    if (value === undefined || value === null) {
      if (fieldSchema.required) {
        typeErrors.push({
          field,
          expected: fieldSchema.type,
          received: "missing",
        });
      }
      continue;
    }

    if (!jsTypeMatches(value, fieldSchema.type)) {
      typeErrors.push({
        field,
        expected: fieldSchema.type,
        received: Array.isArray(value) ? "array" : typeof value,
      });
    }
  }

  if (typeErrors.length > 0) {
    throw new AppError(
      422,
      "SCHEMA_VALIDATION_FAILED",
      "Payload does not match the blueprint field schema.",
      { type_errors: typeErrors },
    );
  }

  // Attach matched rule for downstream use (controller doesn't re-fetch)
  (req as any).transitionRule = rule;
  next();
}
