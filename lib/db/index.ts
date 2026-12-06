import "server-only"

import { migrateDatabase, openDatabase, type Database, type DatabaseHandle } from "./client"
import { seedIfEmpty } from "./seed"

export type { Database } from "./client"

const cache = globalThis as unknown as { __webintentosDatabase?: Promise<DatabaseHandle> }

/**
 * The server's database handle, opened once per process (and kept across hot
 * reloads in development). The embedded PGlite database is migrated and
 * seeded automatically on first use; a hosted database is set up with
 * `npm run db:setup`, or automatically when DB_AUTO_SETUP=true.
 */
export function getDatabase(): Promise<DatabaseHandle> {
  cache.__webintentosDatabase ??= (async () => {
    const handle = await openDatabase()
    if (handle.kind === "pglite" || process.env.DB_AUTO_SETUP === "true") {
      await migrateDatabase(handle)
      await seedIfEmpty(handle.db)
    }
    return handle
  })().catch((error: unknown) => {
    cache.__webintentosDatabase = undefined
    throw error
  })
  return cache.__webintentosDatabase
}

export async function getDb(): Promise<Database> {
  return (await getDatabase()).db
}
