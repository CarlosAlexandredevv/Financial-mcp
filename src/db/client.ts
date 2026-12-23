import "server-only";
import { Pool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  client: ReturnType<typeof postgres> | undefined;
  pool: Pool | undefined;
  database: Database | undefined;
};

function getDatabaseUrl() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL não está definida. Copie .env.example para .env.local e ajuste a conexão.",
    );
  }

  return databaseUrl;
}

function usesNeon(url: string) {
  try {
    return new URL(url).hostname.endsWith("neon.tech");
  } catch {
    return false;
  }
}

export function getDatabase() {
  if (!globalForDb.database) {
    const url = getDatabaseUrl();
    if (usesNeon(url)) {
      const pool = new Pool({ connectionString: url });
      globalForDb.pool = pool;
      globalForDb.database = drizzleNeon(pool, {
        schema,
      }) as unknown as Database;
    } else {
      const client = postgres(url, { prepare: false, max: 10 });
      globalForDb.client = client;
      globalForDb.database = drizzlePostgres(client, { schema });
    }
  }

  return globalForDb.database;
}

export async function withTransaction<T>(
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  return getDatabase().transaction((tx) => fn(tx as unknown as Database));
}

export async function closeDatabase() {
  const client = globalForDb.client;
  const pool = globalForDb.pool;
  globalForDb.client = undefined;
  globalForDb.pool = undefined;
  globalForDb.database = undefined;
  if (client) await client.end({ timeout: 5 });
  if (pool) await pool.end();
}
