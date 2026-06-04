import {
  pgTable,
  uuid,
  varchar,
  boolean,
  integer,
  jsonb,
  text,
  timestamp,
  index,
  unique,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// Tenants
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  apiKeyHash: text("api_key_hash").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Workflow Blueprints
export const workflowBlueprints = pgTable(
  "workflow_blueprints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    // BlueprintConfig shape — validated at application layer
    config: jsonb("config").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    tenantIdx: index("idx_blueprints_tenant").on(table.tenantId),
    tenantVersionUniq: unique("uq_tenant_blueprint_version").on(
      table.tenantId,
      table.version,
    ),
  }),
);

// Workflow Entities
export const workflowEntities = pgTable(
  "workflow_entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    entityType: varchar("entity_type", { length: 100 }).notNull(),
    currentState: varchar("current_state", { length: 100 }).notNull(),
    version: integer("version").notNull().default(1),
    // Dynamic attributes — GIN index for fast deep-nested JSON searching
    attributes: jsonb("attributes")
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    // Composite index enforces tenant isolation on every entity query
    tenantTypeIdx: index("idx_entities_tenant_type").on(
      table.tenantId,
      table.entityType,
    ),
    // GIN index for JSONB attribute searching — declared as a custom SQL index
    // Drizzle doesn't have first-class GIN support yet; we add it via migration SQL below
  }),
);

// ─── audit_events───────
// Append-only. The immutability trigger is applied in the custom migration SQL.

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    entityId: uuid("entity_id").notNull(),
    actorId: text("actor_id").notNull(),
    actorRole: text("actor_role").notNull(),
    actionType: varchar("action_type", { length: 100 }).notNull(),
    oldState: varchar("old_state", { length: 100 }).notNull(),
    newState: varchar("new_state", { length: 100 }).notNull(),
    payloadSnapshot: jsonb("payload_snapshot").notNull(),
    timestamp: timestamp("timestamp", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    // Range-scan: most audit queries filter by tenant + time window
    tenantTsIdx: index("idx_audit_tenant_ts").on(
      table.tenantId,
      table.timestamp,
    ),
    entityIdx: index("idx_audit_entity").on(table.entityId),
  }),
);

// ─── Inferred types─────

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type WorkflowBlueprint = typeof workflowBlueprints.$inferSelect;
export type NewWorkflowBlueprint = typeof workflowBlueprints.$inferInsert;
export type WorkflowEntity = typeof workflowEntities.$inferSelect;
export type NewWorkflowEntity = typeof workflowEntities.$inferInsert;
export type AuditEvent = typeof auditEvents.$inferSelect;
export type NewAuditEvent = typeof auditEvents.$inferInsert;
