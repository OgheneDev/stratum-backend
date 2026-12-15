import { Router } from "express";
import { validate } from "../../middleware/validate.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import { blueprintValidator } from "../../middleware/blueprintValidator";
import { create, list, getOne, mutate, search } from "./entities.controller";
import {
  createEntitySchema,
  mutateEntitySchema,
} from "../../schemas/entities.schema";

export const entitiesRouter = Router();

entitiesRouter.use(authMiddleware);

entitiesRouter.post("/", validate(createEntitySchema), create);
entitiesRouter.get("/", list);
entitiesRouter.get("/search", search);
entitiesRouter.get("/:id", getOne);

// blueprintValidator sits between Zod validation and the controller:
// Rules engine fires here; invalid transitions never reach the entity write
entitiesRouter.post(
  "/:id/mutate",
  validate(mutateEntitySchema),
  blueprintValidator,
  mutate,
);
