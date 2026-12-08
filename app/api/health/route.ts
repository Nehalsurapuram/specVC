import { sql } from "drizzle-orm"
import { NextResponse } from "next/server"

import { getDb } from "@/lib/db"
import { interpreterDiagnostics } from "@/lib/intent/llm"
import { errorFields, logEvent } from "@/lib/observability/log"

export const dynamic = "force-dynamic"

/**
 * Liveness and readiness for uptime monitors and the load balancer. Public and
 * read-only: it reports whether the database answers and which interpreter is
 * active (provider and model name only, never keys or connection strings).
 * `ai` says why the model is or is not used: the provider asked for, whether its
 * key variable is set (true/false, never the value) and the setup problem. A
 * live provider call is made only by the admin-only /api/health/interpreter.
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
  const ai = interpreterDiagnostics()
  const body = {
    status: database.ok ? "ok" : "degraded",
    time: new Date().toISOString(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    checks: { database },
    interpreter: ai.active,
    ai,
  }
  return NextResponse.json(body, { status: database.ok ? 200 : 503, headers: { "cache-control": "no-store" } })
}
