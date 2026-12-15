import { Server as HttpServer } from "http";
import { Server as SocketServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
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

  logger.info("WebSocket server initialized");
  return io;
}

/** Broadcast a successful mutation to all clients in the tenant room */
export function broadcastEntityUpdated(
  tenantId: string,
  payload: WsEntityUpdatedPayload,
): void {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit("entity:updated", payload);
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
