import { NextResponse } from "next/server"

import { handler } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { describeModelFailure, interpretWithModel, interpreterDiagnostics, modelConfig } from "@/lib/intent/llm"

export const dynamic = "force-dynamic"

/**
 * Admin-only connectivity check of the configured model: sends one fixed,
 * harmless objective through the real interpreter call (same prompt, schema
 * and timeout as a workflow) and reports whether a valid interpretation came
 * back. Reports provider, model, latency and the failure in words; never keys.
 * Nothing is planned or executed. Audited, because it spends provider quota.
 */
export const GET = handler("users:manage", async ({ actor, db }) => {
  const diagnostics = interpreterDiagnostics()
  const config = modelConfig()
  const started = performance.now()
  let probe: { ok: boolean; latencyMs: number; module?: string; operation?: string; error?: string } | null = null
  if (config) {
    try {
      const { interpretation } = await interpretWithModel("Show pending orders", undefined, config)
      probe = { ok: true, latencyMs: Math.round(performance.now() - started), module: interpretation.intent.module, operation: interpretation.intent.operation }
    } catch (error) {
      probe = { ok: false, latencyMs: Math.round(performance.now() - started), error: describeModelFailure(error) }
    }
  }
  await writeAudit(db, { actor, source: "system", action: "interpreter.probed", status: probe?.ok ? "success" : "failure", permissionDecision: "allowed", params: { provider: diagnostics.requestedProvider, model: diagnostics.model }, newState: probe ?? { skipped: diagnostics.problem } })
  return NextResponse.json({ ...diagnostics, probe }, { headers: { "cache-control": "no-store" } })
})
