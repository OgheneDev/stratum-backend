import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../models/schema";
import dotenv from "dotenv";
import { logger } from "./logger";

dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  logger.fatal("DATABASE_URL is not defined in environment variables");
  throw new Error("DATABASE_URL is not defined in environment variables");
}

const pool = new Pool({
  connectionString,
  ssl: true,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on("connect", () => {
  logger.info("New PostgreSQL client connected to the pool");
});

pool.on("error", (err) => {
  logger.error(
    { error: err.message },
    "Unexpected error on idle PostgreSQL client",
  );
});

export async function connectDb(): Promise<void> {
  const client = await pool.connect();

  const result = await client.query("SELECT NOW()");
  logger.debug({ dbTime: result.rows[0].now }, "Database time retrieved");

  const tables = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
  `);

  if (tables.rows.length > 0) {
    const tableNames = tables.rows.map((row: any) => row.table_name).join(", ");
    logger.info({ tables: tableNames }, "Database connected — tables found");
  } else {
    logger.warn("No tables found — run npx drizzle-kit push");
  }

  client.release();
  logger.info("Database handshake successful");
}

export async function testConnection(): Promise<boolean> {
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
export { pool };
