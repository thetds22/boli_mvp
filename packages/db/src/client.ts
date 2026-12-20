import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

export type BoliDb = PostgresJsDatabase<typeof schema>;

export interface DbConnection {
  db: BoliDb;
  client: Sql;
}

/**
 * Creates a Drizzle ORM client backed by postgres.js.
 * `prepare: false` is required for Supabase PgBouncer / Transaction Pooler compatibility.
 */
export function createDbClient(databaseUrl: string): DbConnection {
  const client = postgres(databaseUrl, {
    prepare: false,
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  const db = drizzle(client, { schema });
  return { db, client };
}