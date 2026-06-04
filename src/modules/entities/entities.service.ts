/**
 * Entity Service — Phase 3 + Phase 4
 *
 * mutateEntityState() is the heart of the collision barrier.
 * It issues a single atomic UPDATE with a version guard. Drizzle doesn't
 * expose rowCount from its fluent API on Neon HTTP, so we use .returning()
 * and check whether the returned array is empty — empty means the WHERE
 * clause didn't match (collision).
 */
import { and, eq, sql, desc, ilike } from "drizzle-orm";
import { db } from "../../config/db";
import { workflowEntities } from "../../models/schema";
import { redis, tenantStreamChannel } from "../../config/redis";
import { AppError } from "../../middleware/errorHandler.middleware";
import { emitAuditEvent } from "../audit/audit.worker";
import type { WorkflowEntity } from "../../models/schema";
import type { WsEntityUpdatedPayload } from "../../types";

// Create

export interface CreateEntityInput {
  tenant_id: string;
  entity_type: string;
  initial_state: string;
  attributes: Record<string, unknown>;
  actor_id: string;
  actor_role: string;
}

export async function createEntity(
  input: CreateEntityInput,
): Promise<WorkflowEntity> {
  const [entity] = await db
    .insert(workflowEntities)
    .values({
      tenantId: input.tenant_id,
      entityType: input.entity_type,
      currentState: input.initial_state,
      attributes: input.attributes,
    })
    .returning();

  emitAuditEvent({
    tenantId: entity.tenantId,
    entityId: entity.id,
    actorId: input.actor_id,
    actorRole: input.actor_role,
    actionType: "ENTITY_CREATED",
    oldState: "",
    newState: entity.currentState,
    payloadSnapshot: input.attributes,
  });

  return entity;
}

// Read

export async function getEntity(
  tenantId: string,
  entityId: string,
): Promise<WorkflowEntity> {
  const [entity] = await db
    .select()
    .from(workflowEntities)
    .where(
      and(
        eq(workflowEntities.id, entityId),
        eq(workflowEntities.tenantId, tenantId),
      ),
    );

  if (!entity) throw new AppError(404, "ENTITY_NOT_FOUND", "Entity not found");
  return entity;
}

// List

export async function listEntities(
  tenantId: string,
  entityType?: string,
  limit = 50,
  offset = 0,
): Promise<WorkflowEntity[]> {
  const conditions = entityType
    ? and(
        eq(workflowEntities.tenantId, tenantId),
        eq(workflowEntities.entityType, entityType),
      )
    : eq(workflowEntities.tenantId, tenantId);

  return db
    .select()
    .from(workflowEntities)
    .where(conditions)
    .orderBy(desc(workflowEntities.createdAt))
    .limit(limit)
    .offset(offset);
}

//  Mutate (OCC)

export interface MutationCollisionError {
  collision: true;
  entity_id: string;
  stale_version: number;
}

export interface MutationSuccess {
  collision: false;
  entity: WorkflowEntity;
}

export type MutationResult = MutationCollisionError | MutationSuccess;

export interface MutateEntityInput {
  tenant_id: string;
  entity_id: string;
  from_state: string;
  to_state: string;
  payload: Record<string, unknown>;
  expected_version: number;
  actor_id: string;
  actor_role: string;
}

export async function mutateEntityState(
  input: MutateEntityInput,
): Promise<MutationResult> {
  const {
    tenant_id,
    entity_id,
    from_state,
    to_state,
    payload,
    expected_version,
    actor_id,
    actor_role,
  } = input;

  // Phase 3: Atomic OCC UPDATE
  // WHERE includes version + current_state — if another mutation landed first,
  // the version won't match and .returning() comes back empty.
  //
  // attributes || payload merges the incoming payload into the existing JSONB
  // rather than overwriting it entirely, preserving fields not in this payload.
  const updated = await db
    .update(workflowEntities)
    .set({
      currentState: to_state,
      attributes: sql`${workflowEntities.attributes} || ${JSON.stringify(payload)}::jsonb`,
      version: sql`${workflowEntities.version} + 1`,
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(workflowEntities.id, entity_id),
        eq(workflowEntities.tenantId, tenant_id),
        eq(workflowEntities.version, expected_version),
        eq(workflowEntities.currentState, from_state),
      ),
    )
    .returning();

  // ── Collision
  if (updated.length === 0) {
    return { collision: true, entity_id, stale_version: expected_version };
  }

  // ── Success──
  const entity = updated[0];

  // Phase 4: Publish to Redis — all WS server instances pick this up
  const wsPayload: WsEntityUpdatedPayload = {
    entity_id: entity.id,
    tenant_id: entity.tenantId,
    entity_type: entity.entityType,
    old_state: from_state,
    new_state: entity.currentState,
    version: entity.version,
    attributes: entity.attributes as Record<string, unknown>,
    actor_id,
    actor_role,
    timestamp: new Date().toISOString(),
  };

  await redis.publish(
    tenantStreamChannel(tenant_id),
    JSON.stringify(wsPayload),
  );

  // Phase 4: Fire-and-forget audit write — caller is not blocked
  emitAuditEvent({
    tenantId: tenant_id,
    entityId: entity.id,
    actorId: actor_id,
    actorRole: actor_role,
    actionType: "STATE_TRANSITION",
    oldState: from_state,
    newState: to_state,
    payloadSnapshot: payload,
  });

  return { collision: false, entity };
}

// JSONB attribute search (uses GIN index)

export async function searchEntitiesByAttribute(
  tenantId: string,
  jsonPath: string,
  value: unknown,
): Promise<WorkflowEntity[]> {
  // @> (contains) operator triggers the GIN index
  return db
    .select()
    .from(workflowEntities)
    .where(
      and(
        eq(workflowEntities.tenantId, tenantId),
        sql`${workflowEntities.attributes} @> ${JSON.stringify({ [jsonPath]: value })}::jsonb`,
      ),
    )
    .limit(100);
}
