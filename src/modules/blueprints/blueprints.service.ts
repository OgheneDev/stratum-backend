import { eq, desc, sql } from "drizzle-orm";
import { db } from "../../config/db";
import { workflowBlueprints } from "../../models/schema";
import {
  redis,
  blueprintCacheKey,
  BLUEPRINT_TTL_SECONDS,
} from "../../config/redis";
import { AppError } from "../../middleware/errorHandler.middleware";
import type { WorkflowBlueprint } from "../../models/schema";
import type { BlueprintConfig } from "../../types";

/**
 * Inserts a new versioned blueprint (bumps version from current max),
 * then immediately overwrites the Redis cache so the validation middleware
 * uses the new rules on the very next request.
 */
export async function upsertBlueprint(
  tenantId: string,
  config: BlueprintConfig,
): Promise<WorkflowBlueprint> {
  // Get current max version for this tenant
  const [{ maxVersion }] = await db
    .select({
      maxVersion: sql<number>`COALESCE(MAX(${workflowBlueprints.version}), 0)`,
    })
    .from(workflowBlueprints)
    .where(eq(workflowBlueprints.tenantId, tenantId));

  const nextVersion = (maxVersion ?? 0) + 1;

  const [blueprint] = await db
    .insert(workflowBlueprints)
    .values({ tenantId, version: nextVersion, config })
    .returning();

  // Warm cache — atomically overwrites previous version
  await redis.setex(
    blueprintCacheKey(tenantId),
    BLUEPRINT_TTL_SECONDS,
    JSON.stringify(config),
  );

  return blueprint;
}

export async function getLatestBlueprint(
  tenantId: string,
): Promise<WorkflowBlueprint> {
  const [blueprint] = await db
    .select()
    .from(workflowBlueprints)
    .where(eq(workflowBlueprints.tenantId, tenantId))
    .orderBy(desc(workflowBlueprints.version))
    .limit(1);

  if (!blueprint) {
    throw new AppError(
      404,
      "NO_BLUEPRINT",
      "No blueprint found for this tenant",
    );
  }

  // Re-warm cache on explicit fetch
  await redis.setex(
    blueprintCacheKey(tenantId),
    BLUEPRINT_TTL_SECONDS,
    JSON.stringify(blueprint.config),
  );

  return blueprint;
}

/**
 * Called at server boot — loads every tenant's latest blueprint into Redis
 * so the first request after a restart is never a cold cache miss.
 */
export async function warmAllBlueprintsCache(): Promise<void> {
  // DISTINCT ON equivalent in Drizzle — we rank by version DESC and take top 1 per tenant
  // Drizzle doesn't expose DISTINCT ON, so we use a raw SQL subquery approach
  const rows = await db.execute<{
    tenant_id: string;
    config: BlueprintConfig;
  }>(sql`
    SELECT DISTINCT ON (tenant_id) tenant_id, config
    FROM workflow_blueprints
    ORDER BY tenant_id, version DESC
  `);

  if (!rows.rows.length) return;

  const pipeline = redis.pipeline();
  for (const row of rows.rows) {
    pipeline.setex(
      blueprintCacheKey(row.tenant_id),
      BLUEPRINT_TTL_SECONDS,
      JSON.stringify(row.config),
    );
  }
  await pipeline.exec();
}
