import { Request, Response } from "express";
import { upsertBlueprint, getLatestBlueprint } from "./blueprints.service";

/** POST /blueprints — body is the full BlueprintConfig */
export async function createBlueprint(
  req: Request,
  res: Response,
): Promise<void> {
  const blueprint = await upsertBlueprint(req.auth!.tenant_id, req.body);
  res.status(201).json({ success: true, data: { blueprint } });
}

/** GET /blueprints/active */
export async function getActiveBlueprint(
  req: Request,
  res: Response,
): Promise<void> {
  const blueprint = await getLatestBlueprint(req.auth!.tenant_id);
  res.json({ success: true, data: { blueprint } });
}
