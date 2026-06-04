import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middleware/validate.middleware";
import { authMiddleware } from "../../middleware/auth.middleware";
import { register, issueToken, getMe } from "./tenants.controller";

export const tenantsRouter = Router();

tenantsRouter.post(
  "/register",
  validate(z.object({ name: z.string().min(2).max(255) })),
  register,
);

tenantsRouter.post(
  "/token",
  validate(
    z.object({
      api_key: z.string().min(1),
      role: z.string().min(1),
      actor_id: z.string().min(1),
    }),
  ),
  issueToken,
);

tenantsRouter.get("/me", authMiddleware, getMe);
