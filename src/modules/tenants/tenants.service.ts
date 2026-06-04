import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "../../config/db";
import { tenants } from "../../models/schema";
import { AppError } from "../../middleware/errorHandler.middleware";
import type { Tenant } from "../../models/schema";

type PublicTenant = Omit<Tenant, "apiKeyHash">;

export interface RegisterTenantResult {
  tenant: PublicTenant;
  /** Raw API key — shown ONCE, never stored in plain text */
  api_key: string;
}

export async function registerTenant(
  name: string,
): Promise<RegisterTenantResult> {
  const rawApiKey = `strat_${crypto.randomUUID().replace(/-/g, "")}`;
  const hash = await bcrypt.hash(rawApiKey, 12);

  const [tenant] = await db
    .insert(tenants)
    .values({ name, apiKeyHash: hash })
    .returning();

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      isActive: tenant.isActive,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    },
    api_key: rawApiKey,
  };
}

export async function getTenantById(id: string): Promise<PublicTenant> {
  const [tenant] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      isActive: tenants.isActive,
      createdAt: tenants.createdAt,
      updatedAt: tenants.updatedAt,
    })
    .from(tenants)
    .where(eq(tenants.id, id));

  if (!tenant) throw new AppError(404, "TENANT_NOT_FOUND", "Tenant not found");
  return tenant;
}

/**
 * Validates a raw API key against all active tenants.
 * bcrypt is intentionally slow — this only runs at token issuance time,
 * never on subsequent authenticated requests (those use the JWT).
 */
export async function validateApiKey(rawKey: string): Promise<Tenant> {
  const rows = await db
    .select()
    .from(tenants)
    .where(eq(tenants.isActive, true));

  for (const tenant of rows) {
    const match = await bcrypt.compare(rawKey, tenant.apiKeyHash);
    if (match) return tenant;
  }

  throw new AppError(
    401,
    "INVALID_API_KEY",
    "API key is invalid or tenant is inactive",
  );
}
