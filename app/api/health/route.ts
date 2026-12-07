import { sql } from "drizzle-orm"
import { NextResponse } from "next/server"

import { getDb } from "@/lib/db"
import { modelConfig } from "@/lib/intent/llm"
import { errorFields, logEvent } from "@/lib/observability/log"

export const dynamic = "force-dynamic"

/**
 * Liveness and readiness for uptime monitors and the load balancer. Public and
 * read-only: it reports whether the database answers and which interpreter is
 * active (provider and model name only, never keys or connection strings).
 */
export async function GET() {
  const started = performance.now()
  let database: { ok: boolean; latencyMs: number; error?: string }
  try {
    const db = await getDb()
    await db.execute(sql`select 1`)
    database = { ok: true, latencyMs: Math.round(performance.now() - started) }
  } catch (error) {
    logEvent("error", "health.database_unavailable", errorFields(error))
    database = { ok: false, latencyMs: Math.round(performance.now() - started), error: "Database unreachable." }
  }
  const model = modelConfig()
  const body = {
    status: database.ok ? "ok" : "degraded",
    time: new Date().toISOString(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    checks: { database },
    interpreter: model ? model.label : "rules",
  }
  return NextResponse.json(body, { status: database.ok ? 200 : 503, headers: { "cache-control": "no-store" } })
}
