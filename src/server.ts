import "dotenv/config";
import { app } from "./app";
import { logger } from "./config/logger";
import http from "http";
import { warmAllBlueprintsCache } from "./modules/blueprints/blueprints.service";
import { initWebSocketServer } from "./websocket/ws.server";
import { connectRedis } from "./config/redis";
import { connectDb } from "./config/db";

const PORT = parseInt(process.env.PORT || "4000", 10);

async function bootstrap(): Promise<void> {
  await connectDb();
  await connectRedis();
  const httpServer = http.createServer(app);

  // Pre-warm all tenant blueprints into Redis — no cold-cache misses after restart
  await warmAllBlueprintsCache();

  httpServer.listen(PORT, () => {
    initWebSocketServer(httpServer);

    logger.info({ port: PORT, env: process.env.NODE_ENV }, "Stratum is live");
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, "Shutdown signal received");
    httpServer.close(async () => {
      logger.info("HTTP server closed");
      await new Promise((r) => setTimeout(r, 500)); // flush in-flight audit writes
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, "Failed to start server");
  process.exit(1);
});
