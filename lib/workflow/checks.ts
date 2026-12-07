import type { Intent } from "@/lib/intent/schema"

import type { RunCheck } from "./events"

/**
 * The run-level checks made in the "verifying" phase, from stored step inputs
 * and outputs only (database reads, never model text):
 *
 * - every read step reports a count: results, or an explicit "0 results";
 * - the filters the steps actually applied match the ones in the intent;
 * - every write's postcondition held (re-read through a read tool).
 */

interface CheckedStep {
  stepKey: string
  tool: string
  kind: "read" | "write" | "ui"
  status: string
  input: unknown
  output: unknown
  verification: unknown
}

const list = (values: readonly string[]) => [...values].sort().join(", ")

function statusesApplied(step: CheckedStep): string[] | null {
  const input = (step.input ?? {}) as { status?: unknown; params?: unknown }
  if (Array.isArray(input.status)) return input.status.map(String)
  const params = input.params as Record<string, unknown> | undefined
  if (params && typeof params.status === "string") return params.status.split(",").filter(Boolean)
  return null
}

function presetApplied(step: CheckedStep): string | null | undefined {
  const input = (step.input ?? {}) as { dateRange?: { preset?: string } | null }
  if (!("dateRange" in ((step.input ?? {}) as object))) return undefined
  return input.dateRange?.preset ?? null
}

export function runChecks(intent: Pick<Intent, "filters"> | null, steps: CheckedStep[]): RunCheck[] {
  const checks: RunCheck[] = []
  const done = steps.filter((step) => step.status === "completed")

  for (const step of done.filter((entry) => entry.kind === "read")) {
    const total = (step.output as { total?: unknown } | null)?.total
    if (typeof total !== "number") continue
    checks.push({
      label: `${step.stepKey.toUpperCase()} result count`,
      expected: "results, or an explicit 0",
      actual: total === 0 ? "0 results (shown as an empty state)" : `${total.toLocaleString("en-US")} result${total === 1 ? "" : "s"}`,
      ok: Number.isInteger(total) && total >= 0,
    })
  }

  const wanted = intent?.filters.status?.length ? intent.filters.status : null
  if (wanted) {
    for (const step of done.filter((entry) => entry.kind !== "write")) {
      const applied = statusesApplied(step)
      if (!applied) continue
      checks.push({ label: `${step.stepKey.toUpperCase()} status filter`, expected: `status = ${list(wanted)}`, actual: `status = ${list(applied)}`, ok: list(wanted) === list(applied) })
    }
  }

  const preset = intent?.filters.dateRange?.preset
  if (preset) {
    for (const step of done) {
      const applied = presetApplied(step)
      if (applied === undefined) continue
      checks.push({ label: `${step.stepKey.toUpperCase()} date range`, expected: `period = ${preset.replaceAll("_", " ")}`, actual: `period = ${(applied ?? "none").replaceAll("_", " ")}`, ok: applied === preset })
    }
  }

  for (const step of steps.filter((entry) => entry.kind === "write" && entry.verification)) {
    const verification = step.verification as { ok: boolean; field?: string; expected?: unknown; actual?: unknown }
    if (!verification.field) continue
    checks.push({
      label: `${step.stepKey.toUpperCase()} postcondition`,
      expected: `${verification.field} = ${String(verification.expected)}`,
      actual: `${verification.field} = ${String(verification.actual)}`,
      ok: verification.ok,
    })
  }
  return checks
}
