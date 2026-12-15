import { eq, desc, sql } from "drizzle-orm";
import { db } from "../../config/db";
import { workflowBlueprints } from "../../models/schema";
import { AppError } from "../../middleware/errorHandler.middleware";
import type { WorkflowBlueprint } from "../../models/schema";
import type { BlueprintConfig } from "../../types";

/**
 * Inserts a new versioned blueprint (bumps version from current max).
 * The validation middleware reads the latest version, so new rules apply on the
 * very next request.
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

  return blueprint;
}

export async function findLatestBlueprint(
  tenantId: string,
): Promise<WorkflowBlueprint | undefined> {
  const [blueprint] = await db
    .select()
    .from(workflowBlueprints)
    .where(eq(workflowBlueprints.tenantId, tenantId))
    .orderBy(desc(workflowBlueprints.version))
    .limit(1);

  return blueprint;
}

export async function getLatestBlueprint(
  tenantId: string,
): Promise<WorkflowBlueprint> {
  const blueprint = await findLatestBlueprint(tenantId);

  if (!blueprint) {
    throw new AppError(
      404,
      "NO_BLUEPRINT",
      "No blueprint found for this tenant",
    );
  }

  return blueprint;
}
