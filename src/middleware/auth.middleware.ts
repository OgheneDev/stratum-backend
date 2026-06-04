import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "./errorHandler.middleware";
import type { JwtPayload } from "../types";

if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET environment variable is required");
}

const JWT_SECRET = process.env.JWT_SECRET;

export function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new AppError(
      401,
      "MISSING_TOKEN",
      "Authorization header is required",
    );
  }

  const token = header.slice(7);

  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch {
    throw new AppError(401, "INVALID_TOKEN", "Token is invalid or expired");
  }

  if (!payload.sub || !payload.tenant_id || !payload.role) {
    throw new AppError(
      401,
      "MALFORMED_TOKEN",
      "Token is missing required claims",
    );
  }

  req.auth = {
    actor_id: payload.sub,
    tenant_id: payload.tenant_id,
    role: payload.role,
  };
  next();
}
