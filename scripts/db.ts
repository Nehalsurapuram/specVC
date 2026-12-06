/**
 * Database maintenance, run with tsx (works the same in PowerShell, bash and on Vercel):
 *
 *   npm run db:migrate   apply pending migrations
 *   npm run db:seed      seed an empty database (no-op when users exist)
 *   npm run db:setup     migrate, then seed if empty
 *   npm run db:reseed    replace the business dataset, keep users, workflows and the audit trail
 *   npm run db:reset     drop every table, migrate and seed from scratch (destroys the audit trail)
 *
 * Uses DATABASE_URL when set, otherwise the embedded PGlite database in .data/pglite.
 * Stop `npm run dev` before running commands against PGlite: it allows one process at a time.
 */
import { sql } from "drizzle-orm"

import { migrateDatabase, openDatabase } from "../lib/db/client"
import { reseedBusinessData, seedDatabase, seedIfEmpty } from "../lib/db/seed"

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file)
  } catch {
    // The file is optional.
  }
}

const command = process.argv[2]

async function main() {
  const handle = await openDatabase()
  const target = handle.kind === "pglite" ? "embedded PGlite (.data/pglite)" : handle.kind === "neon" ? "Neon" : "PostgreSQL"
  console.log(`Database: ${target}`)
  try {
    switch (command) {
      case "migrate":
        await migrateDatabase(handle)
        console.log("Migrations applied.")
        break
      case "seed":
        console.log((await seedIfEmpty(handle.db)) ? "Seeded." : "Already seeded; nothing to do.")
        break
      case "setup":
        await migrateDatabase(handle)
        console.log("Migrations applied.")
        console.log((await seedIfEmpty(handle.db)) ? "Seeded." : "Already seeded; nothing to do.")
        break
      case "reseed":
        await reseedBusinessData(handle.db)
        console.log("Business data replaced. Users, workflows and the audit trail were kept.")
        break
      case "reset":
        await handle.db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`)
        await handle.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`)
        await handle.db.execute(sql`CREATE SCHEMA public`)
        await migrateDatabase(handle)
        await seedDatabase(handle.db)
        console.log("Database reset and seeded.")
        break
      default:
        console.error("Usage: tsx scripts/db.ts <migrate|seed|setup|reseed|reset>")
        process.exitCode = 1
    }
  } finally {
    await handle.close()
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
