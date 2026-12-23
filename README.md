# Stratum

**Engine-as-a-Service (EaaS)** — A domain-agnostic, multi-tenant workflow engine API. Any B2B enterprise client can register, upload a JSON workflow configuration, and immediately run a real-time, highly concurrent, conflict-free operations backend.

Built with Node.js, TypeScript, PostgreSQL (Neon), Drizzle ORM, and WebSockets.

---

## What It Does

Stratum gives any tenant a live, configurable workflow engine without them building one. A logistics company uses it to track shipments through states. An aviation company uses it for flight ops. A healthcare company uses it for patient workflows. The engine doesn't know or care about the domain — tenants upload their own state machines and Stratum enforces them.

Every state mutation goes through:

- **Blueprint validation** — transition validity, RBAC, and field schema checked against the tenant's latest blueprint before the entity is written
- **Optimistic Concurrency Control** — atomic version-gated SQL updates, no explicit locking, specialized collision responses
- **Real-time broadcast** — successful mutations pushed over WebSocket to every connected client in that tenant's room
- **Async audit trail** — every mutation appended to an immutable ledger asynchronously, never blocking the live client

---

## Tech Stack

| Layer           | Technology                                            |
| --------------- | ----------------------------------------------------- |
| Runtime         | Node.js 20+ / TypeScript                              |
| Framework       | Express 5                                             |
| Database        | PostgreSQL via [Neon](https://neon.tech) (serverless) |
| ORM             | Drizzle ORM                                           |
| Real-time       | Socket.IO (WebSockets)                                |
| Logging         | Pino + pino-pretty                                    |
| Validation      | Zod                                                   |

---

## Project Structure

```
src/
├── config/
│   ├── logger.ts           # Pino logger
│   └── db.ts               # Neon + Drizzle client
├── models/
│   └── schema.ts           # Drizzle schema — all tables + inferred types
├── types/
│   └── index.ts            # App-layer types (blueprint config, JWT, WS events)
├── middleware/
│   ├── requestLogger.middleware.ts # pino-http request logger
│   ├── errorHandler.middleware.ts  # AppError class + global error handler
│   ├── validate.middleware.ts      # Zod body validation middleware
│   ├── auth.middleware.ts          # JWT verification middleware
│   └── blueprintValidator.ts       # Rules engine, reads the latest blueprint
├── schemas/                # Zod schemas for blueprint and entity requests
├── modules/
│   ├── tenants/            # Registration, API key issuance, JWT tokens
│   ├── blueprints/         # Workflow config upload and versioning
│   ├── entities/           # Core ledger — create, list, OCC mutations, search
│   └── audit/              # Async append-only audit event writer
├── websocket/
│   └── ws.server.ts        # Socket.IO server + tenant rooms
├── app.ts                  # Express app + route wiring
└── server.ts               # Entry point — connects DB, boots HTTP + WebSocket
```

---

## Prerequisites

- Node.js 20+
- A [Neon](https://neon.tech) account (free tier is sufficient)

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/OgheneDev/stratum-backend.git
cd stratum-backend
npm install
```

### 2. Configure environment

Create a `.env` file in the project root:

```env
NODE_ENV=development
PORT=4000
LOG_LEVEL=info

# Neon — from your Neon project dashboard under Connection Details
# Use the connection pooler string (starts with postgres://...pooler.neon.tech)
DATABASE_URL=postgresql://user:password@ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require

# Origin allowed to call the API from a browser
FRONTEND_URL=http://localhost:3000

# Generate a strong secret:
# node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
JWT_SECRET=your_64_character_minimum_secret_here
JWT_EXPIRES_IN=7d
```

### 3. Push the database schema

Stratum uses `drizzle-kit push` — this introspects your schema and applies it directly to Neon without generating migration files.

```bash
npx drizzle-kit push
```

You should see all four tables created: `tenants`, `workflow_blueprints`, `workflow_entities`, `audit_events`.

After pushing, open the **Neon SQL Editor** in your dashboard and run the following to add the GIN index and immutability trigger — these can't be expressed in the Drizzle schema DSL:

```sql
-- GIN index for fast JSONB attribute searching
CREATE INDEX IF NOT EXISTS idx_entities_attributes_gin
  ON workflow_entities USING GIN (attributes);

-- Immutability guard — blocks UPDATE and DELETE on audit_events at the DB level
CREATE OR REPLACE FUNCTION audit_immutability_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only — UPDATE and DELETE are forbidden';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_events;
CREATE TRIGGER trg_audit_no_update
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_immutability_guard();
```

### 4. Start the server

```bash
# Development (watch mode)
npm run dev

# Production
npm run build && npm start
```

Server starts on `http://localhost:4000` by default.

---

## How Tenants Use the Platform

Stratum is a **pure API** — no UI. Tenants integrate it as a backend infrastructure layer and build their own dashboards on top.

The flow:

1. **Register** to get an API key
2. **Exchange the API key for a JWT** (bring your own `role` and `actor_id` from your user system)
3. **Upload a blueprint** — define your states, transitions, who can perform them, and what fields each transition requires
4. **Create entities** — the things you want to track (shipments, flights, patients, orders)
5. **Mutate entities** — move them through your workflow states
6. **Listen in real-time** — connect a WebSocket client and receive live `entity:updated` events

The engine is **user-model-agnostic** — it has no users table and no concept of what a user is. You supply `actor_id` and `role` from your own auth system when exchanging for a JWT. Stratum stamps these onto the audit trail and uses `role` for RBAC checks against your blueprint.

---

## API Reference

All protected routes require:

```
Authorization: Bearer <token>
```

### Tenants

#### `POST /tenants/register`

Register a new tenant. Returns a raw API key — **store it immediately, it is never shown again**.

**Body:**

```json
{
  "name": "Apex Logistics"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "tenant": { "id": "...", "name": "Apex Logistics", "isActive": true },
    "api_key": "strat_abc123...",
    "warning": "Store this API key securely. It will not be shown again."
  }
}
```

---

#### `POST /tenants/token`

Exchange an API key for a signed JWT. Pass `role` and `actor_id` from your own system.

**Body:**

```json
{
  "api_key": "strat_abc123...",
  "role": "dispatcher",
  "actor_id": "user_001"
}
```

**Response:**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGc...",
    "tenant_id": "...",
    "expires_in": "7d"
  }
}
```

---

#### `GET /tenants/me` 🔒

Returns the authenticated tenant's profile.

---

### Blueprints

#### `POST /blueprints` 🔒

Upload a workflow blueprint. Creates a new version — previous versions are preserved. The validator always reads the latest version, so new rules apply on the very next request.

**Body:**

```json
{
  "entity_types": ["shipment"],
  "transitions": [
    {
      "from_state": "pending",
      "to_state": "in_transit",
      "allowed_roles": ["dispatcher", "admin"],
      "payload_schema": {
        "driver_id": { "type": "string", "required": true },
        "vehicle_id": { "type": "string", "required": true },
        "estimated_km": { "type": "number", "required": false }
      }
    },
    {
      "from_state": "in_transit",
      "to_state": "delivered",
      "allowed_roles": ["driver", "admin"],
      "payload_schema": {
        "delivery_photo_url": { "type": "string", "required": true },
        "recipient_name": { "type": "string", "required": true }
      }
    }
  ]
}
```

**Field schema types:** `string` | `number` | `boolean` | `object` | `array`

---

#### `GET /blueprints/active` 🔒

Returns the latest blueprint version for the authenticated tenant.

---

### Entities

#### `POST /entities` 🔒

Create a new entity in its initial state.

**Body:**

```json
{
  "entity_type": "shipment",
  "initial_state": "pending",
  "attributes": {
    "origin": "Lagos",
    "destination": "Abuja",
    "weight_kg": 120
  }
}
```

---

#### `GET /entities` 🔒

List all entities for the tenant. Optionally filter by type.

**Query params:** `entity_type`, `limit` (default 50), `offset` (default 0)

```
GET /entities?entity_type=shipment&limit=20&offset=0
```

---

#### `GET /entities/:id` 🔒

Fetch a single entity by ID. Returns 404 if it belongs to a different tenant.

---

#### `POST /entities/:id/mutate` 🔒

Transition an entity to a new state. This is the core operation.

The request passes through the **blueprint validator** before the entity is written:

- Checks the transition exists in the matrix
- Checks the actor's role is in `allowed_roles`
- Validates every payload field against the declared `payload_schema` types

Then executes an **atomic OCC update** — if another mutation landed on the same version first, returns a `MUTATION_COLLISION` instead of applying a dirty write.

**Body:**

```json
{
  "from_state": "pending",
  "to_state": "in_transit",
  "version": 1,
  "payload": {
    "driver_id": "drv_001",
    "vehicle_id": "veh_truck_42",
    "estimated_km": 530
  }
}
```

**Success response:**

```json
{
  "success": true,
  "data": {
    "entity": {
      "currentState": "in_transit",
      "version": 2,
      ...
    }
  }
}
```

**Collision response (409):**

```json
{
  "success": false,
  "error": {
    "code": "MUTATION_COLLISION",
    "message": "Another actor modified this entity before your request landed. Fetch the latest state and retry.",
    "entity_id": "...",
    "stale_version": 1
  }
}
```

When a collision occurs, the client should `GET /entities/:id` to retrieve the current version and retry with the updated version number.

---

#### `GET /entities/search` 🔒

Search entities by a top-level JSONB attribute value. Uses the GIN index.

```
GET /entities/search?path=origin&value=Lagos
GET /entities/search?path=weight_kg&value=120
```

---

### Health

#### `GET /health`

Liveness check. No auth required.

```json
{ "status": "ok", "ts": "2024-01-01T00:00:00.000Z" }
```

---

## WebSocket

Connect with a JWT in the handshake auth:

```javascript
const socket = io("http://localhost:4000", {
  auth: { token: "eyJhbGc..." },
});
```

Clients are automatically joined to their tenant's private room. They cannot subscribe to or receive events from any other tenant.

### Events received

**`connected`** — emitted immediately on successful auth:

```json
{
  "message": "Connected to EaaS real-time stream",
  "tenant_id": "..."
}
```

**`entity:updated`** — emitted after every successful mutation:

```json
{
  "entity_id": "...",
  "tenant_id": "...",
  "entity_type": "shipment",
  "old_state": "pending",
  "new_state": "in_transit",
  "version": 2,
  "attributes": { ... },
  "actor_id": "user_001",
  "actor_role": "dispatcher",
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

Collisions are not broadcast. Only the client whose write lost is told, through the `409` response to its request.

---

## Blueprint Design Guide

A blueprint defines your entire workflow. You upload it once and update it by uploading a new version — previous versions are preserved for audit purposes.

### States

States are implicit — they're just strings. You don't declare them separately. Any `from_state` or `to_state` value in a transition is automatically a valid state.

### Transitions

Each transition defines:

- The state the entity must currently be in (`from_state`)
- The state it's moving to (`to_state`)
- Which roles are allowed to perform it (`allowed_roles`)
- What fields the payload must contain and their types (`payload_schema`)

### RBAC

Roles are strings you define. They come from your own user system via the `role` claim in the JWT. Stratum doesn't manage roles — it just enforces them against your blueprint.

### Example: Multi-state logistics blueprint

```json
{
  "entity_types": ["shipment"],
  "transitions": [
    {
      "from_state": "pending",
      "to_state": "assigned",
      "allowed_roles": ["dispatcher"],
      "payload_schema": {
        "driver_id": { "type": "string", "required": true }
      }
    },
    {
      "from_state": "assigned",
      "to_state": "in_transit",
      "allowed_roles": ["driver"],
      "payload_schema": {
        "departed_at": { "type": "string", "required": true }
      }
    },
    {
      "from_state": "in_transit",
      "to_state": "delivered",
      "allowed_roles": ["driver"],
      "payload_schema": {
        "recipient_name": { "type": "string", "required": true },
        "delivery_photo_url": { "type": "string", "required": true }
      }
    },
    {
      "from_state": "pending",
      "to_state": "cancelled",
      "allowed_roles": ["admin"],
      "payload_schema": {
        "reason": { "type": "string", "required": true }
      }
    }
  ]
}
```

---

## Error Reference

| Code                       | Status | Meaning                                               |
| -------------------------- | ------ | ----------------------------------------------------- |
| `MISSING_TOKEN`            | 401    | No Authorization header                               |
| `INVALID_TOKEN`            | 401    | Token is malformed or expired                         |
| `MALFORMED_TOKEN`          | 401    | Token missing required claims                         |
| `INVALID_API_KEY`          | 401    | API key not found or tenant inactive                  |
| `FORBIDDEN_TRANSITION`     | 403    | Actor's role not in `allowed_roles`                   |
| `ENTITY_NOT_FOUND`         | 404    | Entity doesn't exist or belongs to a different tenant |
| `TENANT_NOT_FOUND`         | 404    | Tenant not found                                      |
| `NO_BLUEPRINT`             | 422    | No blueprint uploaded yet (404 on `/blueprints/active`) |
| `INVALID_TRANSITION`       | 422    | Transition not defined in the blueprint matrix        |
| `SCHEMA_VALIDATION_FAILED` | 422    | Payload field type mismatch against blueprint schema  |
| `MUTATION_COLLISION`       | 409    | OCC version conflict — another write landed first     |
| `RATE_LIMITED`             | 429    | More than 100 requests in 15 minutes                  |
| `INTERNAL_SERVER_ERROR`    | 500    | Unexpected error                                      |

---

## Available Scripts

```bash
npm run dev          # Start in watch mode (tsx)
npm run build        # Compile TypeScript to dist/
npm start            # Run compiled output
npx drizzle-kit push # Push schema changes to Neon
npx drizzle-kit studio # Open Drizzle Studio (DB browser)
```

---

## Architecture Notes

### Tenant Isolation

Every database query includes a `tenant_id` condition. A composite index on `(tenant_id, entity_type)` enforces this at the query level. WebSocket rooms are scoped to `tenant:{id}` — clients cannot join or receive events from other tenants.

### Optimistic Concurrency Control

The mutation UPDATE includes `WHERE version = $expected AND current_state = $from_state`. If another mutation landed first, the version won't match and `.returning()` comes back empty — this is the collision signal. No `SELECT FOR UPDATE`, and no lock is held while a user decides what to do.

### Real-Time Broadcast

After a successful mutation, the server emits `entity:updated` straight to the tenant's Socket.IO room. Rooms live in the memory of a single Node process, so Stratum currently runs as one instance. Running several behind a load balancer would need a shared adapter, such as the Socket.IO Redis adapter, so an event reaches clients connected to other instances.

### Async Audit Writes

`emitAuditEvent()` fires a Node.js EventEmitter event and returns immediately. The database write happens on the next event loop tick. The client receives their WebSocket confirmation before the audit row is committed to disk.

### Blueprint Lookup

The validator reads the tenant's latest blueprint from PostgreSQL on every mutation. That costs one extra query per request, but there is no cache to keep in sync and an uploaded blueprint takes effect immediately.

### Why There Is No Redis

An earlier version cached blueprints in Redis and broadcast events through Redis Pub/Sub. It was removed to fit free-tier hosting limits. The trade-off is the extra query and the single-instance limit described above.
