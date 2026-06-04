import Redis from "ioredis";
import { logger } from "./logger";

if (!process.env.REDIS_URL) {
  throw new Error("REDIS_URL environment variable is required");
}

function makeRedisClient(name: string): Redis {
  const url = process.env.REDIS_URL!;
  const isTLS = url.startsWith("rediss://");

  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    // Upstash uses self-signed certs on the TLS endpoint — this is required
    ...(isTLS ? { tls: { rejectUnauthorized: false } } : {}),
  });

  client.on("error", (err) =>
    logger.error({ err, client: name }, "Redis error"),
  );
  return client;
}

// General-purpose client (get / set / publish)
export const redis = makeRedisClient("main");

// Dedicated subscriber — once subscribed, Redis disallows regular commands
// on the same connection, so it must be a separate instance
export const redisSub = makeRedisClient("subscriber");

export async function connectRedis(): Promise<void> {
  await redis.connect();
  await redisSub.connect();
  logger.info("Upstash Redis connected");
}

// Blueprint cache TTL: 1 hour. Refreshed on every blueprint write.
export const BLUEPRINT_TTL_SECONDS = 3600;

export function blueprintCacheKey(tenantId: string): string {
  return `blueprint:${tenantId}`;
}

export function tenantStreamChannel(tenantId: string): string {
  return `tenant:${tenantId}:stream`;
}
