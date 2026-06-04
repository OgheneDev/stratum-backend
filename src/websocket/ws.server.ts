import { Server as HttpServer } from "http";
import { Server as SocketServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { redisSub } from "../config/redis";
import { logger } from "../config/logger";
import type {
  JwtPayload,
  WsEntityUpdatedPayload,
  WsMutationCollisionPayload,
} from "../types";

const JWT_SECRET = process.env.JWT_SECRET!;

let io: SocketServer;

function authenticateSocket(socket: Socket): JwtPayload | null {
  try {
    const token =
      (socket.handshake.auth?.token as string) ||
      (socket.handshake.headers?.authorization as string)?.replace(
        "Bearer ",
        "",
      );

    if (!token) return null;
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    if (!payload.tenant_id || !payload.sub) return null;
    return payload;
  } catch {
    return null;
  }
}

export function initWebSocketServer(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    transports: ["websocket", "polling"],
  });

  // ── Auth guard — reject before connection is fully established ────────────
  io.use((socket, next) => {
    const payload = authenticateSocket(socket);
    if (!payload) return next(new Error("UNAUTHORIZED"));
    (socket as any).authPayload = payload;
    return next();
  });

  // ── Connection ────────────────────────────────────────────────────────────
  io.on("connection", (socket: Socket) => {
    const auth = (socket as any).authPayload as JwtPayload;
    const tenantRoom = `tenant:${auth.tenant_id}`;

    // Clients can ONLY join their own tenant room — no cross-tenant ever
    socket.join(tenantRoom);

    logger.info(
      { socket_id: socket.id, tenant_id: auth.tenant_id, actor_id: auth.sub },
      "WebSocket client connected",
    );

    socket.emit("connected", {
      message: "Connected to EaaS real-time stream",
      tenant_id: auth.tenant_id,
    });

    socket.on("disconnect", (reason) => {
      logger.info(
        { socket_id: socket.id, tenant_id: auth.tenant_id, reason },
        "Client disconnected",
      );
    });
  });

  // ── Redis pub/sub bridge ──────────────────────────────────────────────────
  // One pattern subscription covers ALL tenants.
  // Each Node instance inspects its own local socket rooms and only emits
  // to rooms it actually holds — this is what makes horizontal scaling work.
  redisSub.psubscribe("tenant:*:stream", (err, count) => {
    if (err) {
      logger.error({ err }, "Failed to subscribe to Redis tenant streams");
      return;
    }
    logger.info({ subscriptions: count }, "Redis pub/sub bridge active");
  });

  redisSub.on(
    "pmessage",
    (_pattern: string, channel: string, message: string) => {
      // channel format: "tenant:{tenant_id}:stream"
      const parts = channel.split(":");
      if (parts.length !== 3) return;

      const tenantId = parts[1];
      const tenantRoom = `tenant:${tenantId}`;

      let payload: WsEntityUpdatedPayload;
      try {
        payload = JSON.parse(message);
      } catch (err) {
        logger.warn({ err, channel }, "Failed to parse Redis pub/sub message");
        return;
      }

      const roomSockets = io.sockets.adapter.rooms.get(tenantRoom);
      if (!roomSockets || roomSockets.size === 0) return;

      io.to(tenantRoom).emit("entity:updated", payload);

      logger.debug(
        {
          tenant_id: tenantId,
          entity_id: payload.entity_id,
          sockets: roomSockets.size,
        },
        "Broadcast entity:updated",
      );
    },
  );

  logger.info("WebSocket server initialized");
  return io;
}

/** Broadcast a collision event to all clients in the tenant room */
export function broadcastCollision(
  tenantId: string,
  payload: WsMutationCollisionPayload,
): void {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("mutation:collision", payload);
}

export { io };
