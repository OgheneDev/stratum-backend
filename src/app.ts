import "dotenv/config";
import express from "express";
import cors from "cors";
import { requestLogger } from "./middleware/requestLogger.middleware";
import { errorHandler } from "./middleware/errorHandler.middleware";
import { tenantsRouter } from "./modules/tenants/tenants.routes";
import { blueprintsRouter } from "./modules/blueprints/blueprints.routes";
import { entitiesRouter } from "./modules/entities/entities.routes";
import rateLimit from "express-rate-limit";

export const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

// Rate Limiters
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests, please try again later.",
    },
  },
});

app.use(express.json({ limit: "1mb" }));
app.use(requestLogger);
app.use(globalLimiter);

app.get("/health", (_req, res) => {
  res.json({ status: "ok", ts: new Date().toISOString() });
});

app.use("/tenants", tenantsRouter);
app.use("/blueprints", blueprintsRouter);
app.use("/entities", entitiesRouter);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});

app.use(errorHandler);
