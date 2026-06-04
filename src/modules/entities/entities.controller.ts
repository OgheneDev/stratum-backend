import { Request, Response } from "express";
import {
  createEntity,
  getEntity,
  listEntities,
  mutateEntityState,
  searchEntitiesByAttribute,
} from "./entities.service";

/** POST /entities */
export async function create(req: Request, res: Response): Promise<void> {
  const { entity_type, initial_state, attributes } = req.body as {
    entity_type: string;
    initial_state: string;
    attributes: Record<string, unknown>;
  };

  const entity = await createEntity({
    tenant_id: req.auth!.tenant_id,
    entity_type,
    initial_state,
    attributes: attributes ?? {},
    actor_id: req.auth!.actor_id,
    actor_role: req.auth!.role,
  });

  res.status(201).json({ success: true, data: { entity } });
}

/** GET /entities?entity_type=shipment&limit=20&offset=0 */
export async function list(req: Request, res: Response): Promise<void> {
  const entity_type = req.query.entity_type as string | undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
  const offset = req.query.offset
    ? parseInt(req.query.offset as string, 10)
    : 0;

  const entities = await listEntities(
    req.auth!.tenant_id,
    entity_type,
    limit,
    offset,
  );
  res.json({ success: true, data: { entities, count: entities.length } });
}

/** GET /entities/:id */
export async function getOne(req: Request, res: Response): Promise<void> {
  const entity = await getEntity(
    req.auth!.tenant_id,
    req.params["id"] as string,
  );
  res.json({ success: true, data: { entity } });
}

/**
 * POST /entities/:id/mutate
 * blueprintValidator middleware has already cleared transition + RBAC + schema
 * before this controller runs.
 */
export async function mutate(req: Request, res: Response): Promise<void> {
  const { from_state, to_state, payload, version } = req.body as {
    from_state: string;
    to_state: string;
    payload: Record<string, unknown>;
    version: number;
  };

  const result = await mutateEntityState({
    tenant_id: req.auth!.tenant_id,
    entity_id: req.params["id"] as string,
    from_state,
    to_state,
    payload,
    expected_version: version,
    actor_id: req.auth!.actor_id,
    actor_role: req.auth!.role,
  });

  if (result.collision) {
    // No broadcast. Specialized 409 response — client re-fetches and retries.
    res.status(409).json({
      success: false,
      error: {
        code: "MUTATION_COLLISION",
        message:
          "Another actor modified this entity before your request landed. Fetch the latest state and retry.",
        entity_id: result.entity_id,
        stale_version: result.stale_version,
      },
    });
    return;
  }

  res.json({ success: true, data: { entity: result.entity } });
}

/** GET /entities/search?path=cargo_weight&value=500 */
export async function search(req: Request, res: Response): Promise<void> {
  const path = req.query.path as string;
  const value = req.query.value as string;

  let parsedValue: unknown = value;
  try {
    parsedValue = JSON.parse(value);
  } catch {
    /* keep as string */
  }

  const entities = await searchEntitiesByAttribute(
    req.auth!.tenant_id,
    path,
    parsedValue,
  );
  res.json({ success: true, data: { entities, count: entities.length } });
}
