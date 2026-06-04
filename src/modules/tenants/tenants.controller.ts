import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import {
  registerTenant,
  validateApiKey,
  getTenantById,
} from "./tenants.service";

const JWT_SECRET = process.env.JWT_SECRET!;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

/** POST /tenants/register — { name } */
export async function register(req: Request, res: Response): Promise<void> {
  const { name } = req.body as { name: string };
  const result = await registerTenant(name);

  res.status(201).json({
    success: true,
    data: {
      tenant: result.tenant,
      api_key: result.api_key,
      warning: "Store this API key securely. It will not be shown again.",
    },
  });
}

/**
 * POST /tenants/token
 * Exchanges an API key for a signed JWT.
 * The engine is user-model-agnostic — you supply role + actor_id from your own system.
 */
export async function issueToken(req: Request, res: Response): Promise<void> {
  const { api_key, role, actor_id } = req.body as {
    api_key: string;
    role: string;
    actor_id: string;
  };

  const tenant = await validateApiKey(api_key);

  const token = jwt.sign(
    { sub: actor_id, tenant_id: tenant.id, role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN } as jwt.SignOptions,
  );

  res.json({
    success: true,
    data: { token, tenant_id: tenant.id, expires_in: JWT_EXPIRES_IN },
  });
}

/** GET /tenants/me */
export async function getMe(req: Request, res: Response): Promise<void> {
  const tenant = await getTenantById(req.auth!.tenant_id);
  res.json({ success: true, data: { tenant } });
}
