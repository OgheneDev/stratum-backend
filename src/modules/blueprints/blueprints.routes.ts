import { Router } from "express";
import { validate } from "../../middleware/validate.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import { createBlueprint, getActiveBlueprint } from "./blueprints.controller";
import { blueprintConfigSchema } from "../../schemas/blueprints.schema";

export const blueprintsRouter = Router();

blueprintsRouter.use(authMiddleware);

blueprintsRouter.post("/", validate(blueprintConfigSchema), createBlueprint);
blueprintsRouter.get("/active", getActiveBlueprint);
