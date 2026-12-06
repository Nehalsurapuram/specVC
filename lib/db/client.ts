import { mkdirSync } from "node:fs"
import path from "node:path"

import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"

import * as schema from "./schema"

/**
 * One database handle for the whole server.
 *
 * - DATABASE_URL on neon.tech: Neon's serverless driver (WebSocket pool, supports transactions).
 * - Any other DATABASE_URL: node-postgres.
 * - No DATABASE_URL: PGlite, a real PostgreSQL compiled to WebAssembly, stored in
 *   .data/pglite. It is migrated and seeded on first use, so `npm run dev` works
 *   with no setup. Tests use an in-memory PGlite (lib/db/testing.ts).
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>
export type DatabaseKind = "neon" | "postgres" | "pglite"

export interface DatabaseHandle {
  db: Database
  kind: DatabaseKind
  close: () => Promise<void>
}

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle")

function kindFor(url: string | undefined): DatabaseKind {
  if (!url) return "pglite"
  if (process.env.DATABASE_DRIVER === "neon" || process.env.DATABASE_DRIVER === "postgres") return process.env.DATABASE_DRIVER
  try {
    return new URL(url).hostname.endsWith(".neon.tech") ? "neon" : "postgres"
  } catch {
    return "postgres"
  }
}

export async function openDatabase(options: { url?: string; dataDir?: string } = {}): Promise<DatabaseHandle> {
  const url = options.url ?? process.env.DATABASE_URL
  const kind = kindFor(url)

  if (kind === "neon") {
    const { Pool, neonConfig } = await import("@neondatabase/serverless")
    const { drizzle } = await import("drizzle-orm/neon-serverless")
    if (typeof WebSocket === "undefined") {
      throw new Error("The Neon driver needs a global WebSocket (Node.js 22 or newer).")
    }
    neonConfig.webSocketConstructor = WebSocket
    const pool = new Pool({ connectionString: url, max: 5 })
    return { db: drizzle({ client: pool, schema }) as unknown as Database, kind, close: () => pool.end() }
  }

  if (kind === "postgres") {
    const { Pool } = await import("pg")
    const { drizzle } = await import("drizzle-orm/node-postgres")
    const pool = new Pool({ connectionString: url, max: 5 })
    return { db: drizzle({ client: pool, schema }) as unknown as Database, kind, close: () => pool.end() }
  }

  if (process.env.VERCEL && !options.dataDir) {
    throw new Error("DATABASE_URL is not set. On Vercel, connect a Neon (or other PostgreSQL) database and set DATABASE_URL; the embedded database is for local development only.")
  }
  const { PGlite } = await import("@electric-sql/pglite")
  const { drizzle } = await import("drizzle-orm/pglite")
  const dataDir = options.dataDir ?? process.env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite")
  if (dataDir !== "memory://") mkdirSync(path.dirname(dataDir), { recursive: true }) // PGlite creates the folder itself, not its parents
  const client = dataDir === "memory://" ? new PGlite() : new PGlite(dataDir)
  return { db: drizzle({ client, schema }) as unknown as Database, kind, close: () => client.close() }
}

/** Applies every migration in drizzle/ that has not run yet. */
export async function migrateDatabase(handle: DatabaseHandle, migrationsFolder = MIGRATIONS_FOLDER): Promise<void> {
  if (handle.kind === "neon") {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(handle.db as any, { migrationsFolder })
  } else if (handle.kind === "postgres") {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(handle.db as any, { migrationsFolder })
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(handle.db as any, { migrationsFolder })
  }
}
