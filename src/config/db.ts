import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../models/schema";
import dotenv from "dotenv";
import { logger } from "./logger";

// Load environment variables HERE
dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  logger.fatal("DATABASE_URL is not defined in environment variables");
  throw new Error("DATABASE_URL is not defined in environment variables");
}

logger.debug("Attempting to connect to database...");
// Fix: Combine into a single string or use object format
const maskedConnectionString = connectionString.replace(/:[^:@]*@/, ":****@");
logger.debug(
  { connectionString: maskedConnectionString },
  "📡 Database connection details",
);

const pool = new Pool({
  connectionString,
  ssl: true, // change this from { rejectUnauthorized: false }
  max: 5, // reduce from 20 — Neon free tier has connection limits
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// Event listeners
pool.on("connect", () => {
  logger.info("✅ New PostgreSQL client connected to the pool");
});

pool.on("error", (err) => {
  logger.error(
    { error: err.message },
    "❌ Unexpected error on idle PostgreSQL client",
  );
});

// Test connection IMMEDIATELY
(async () => {
  try {
    const client = await pool.connect();
    logger.info("✅ Database handshake successful: Connection established.");

    // Optional: Test a simple query
    const result = await client.query("SELECT NOW()");
    logger.debug({ dbTime: result.rows[0].now }, "⏰ Database time retrieved");

    // Check if our tables exist
    const tables = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    logger.info(
      { tableCount: tables.rows.length },
      "📊 Existing tables query completed",
    );
    if (tables.rows.length > 0) {
      const tableNames = tables.rows.map((row) => row.table_name).join(", ");
      logger.debug({ tables: tableNames }, "Available tables in database");
    } else {
      logger.warn("⚠️ No tables found - you may need to push your schema");
    }

    client.release();
  } catch (err) {
    logger.error(
      {
        error: err instanceof Error ? err.message : String(err),
      },
      "🚫 Database connection failed",
    );
    // Use separate log calls for troubleshooting tips
    logger.info("🔧 Troubleshooting tips:");
    logger.info("1. Check if your Neon database is active");
    logger.info("2. Verify the connection string in Neon Console");
    logger.info("3. Check if your IP is whitelisted in Neon");
    logger.info("4. Try the connection string directly in a PostgreSQL client");
  }
})();

// Test connection function for use elsewhere
export async function testConnection() {
  try {
    const client = await pool.connect();
    client.release();
    return true;
  } catch (err) {
    logger.error({ error: err }, "Database connection test failed");
    return false;
  }
}

export const db = drizzle(pool, { schema });

// Export pool for manual queries if needed
export { pool };
