import { defineConfig } from "drizzle-kit"

/**
 * drizzle-kit configuration. `npm run db:generate` writes SQL migrations to
 * drizzle/ from lib/db/schema.ts; `npm run db:migrate` applies them with the
 * same driver selection the app uses (scripts/db.ts), so it works for Neon,
 * any PostgreSQL URL and the embedded PGlite database.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
})
