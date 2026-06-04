/**
 * Audit Worker — Phase 4
 *
 * Fire-and-forget: the calling code emits an event and continues immediately.
 * The worker writes to audit_events on the next event loop tick.
 * The client receives their WebSocket confirmation before the disk write lands.
 */
import { EventEmitter } from "events";
import { db } from "../../config/db";
import { auditEvents } from "../../models/schema";
import { logger } from "../../config/logger";
import type { NewAuditEvent } from "../../models/schema";

type AuditPayload = Omit<NewAuditEvent, "id" | "timestamp">;

class AuditWorker extends EventEmitter {
  constructor() {
    super();
    this.on("audit", (payload: AuditPayload) => {
      this.write(payload).catch((err) =>
        logger.error({ err, payload }, "Audit write failed"),
      );
    });
  }

  private async write(payload: AuditPayload): Promise<void> {
    await db.insert(auditEvents).values(payload);
    logger.debug(
      { entity_id: payload.entityId, action: payload.actionType },
      "Audit event written",
    );
  }
}

export const auditWorker = new AuditWorker();

export function emitAuditEvent(payload: AuditPayload): void {
  auditWorker.emit("audit", payload);
}
