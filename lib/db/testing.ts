import { migrateDatabase, openDatabase, type DatabaseHandle } from "./client"
import { seedDatabase } from "./seed"

/** An in-memory PGlite database, migrated and seeded, for tests. */
export async function createTestDatabase(now: Date = new Date()): Promise<DatabaseHandle> {
  const handle = await openDatabase({ url: "", dataDir: "memory://" })
  await migrateDatabase(handle)
  await seedDatabase(handle.db, now)
  return handle
}
