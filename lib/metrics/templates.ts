import "server-only"

import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { interpretWithRules } from "@/lib/intent/rules"
import { buildPlan, PlanError } from "@/lib/planner"
import type { Plan } from "@/lib/workflow/types"

import { exampleCommand, manualActionCount, OBJECTIVE_BASELINES, type ExampleRecord, type ObjectiveBaseline } from "./baselines"

/**
 * The supported objective families with the plan the real planner builds for
 * each example, the manual baseline, and what completed runs actually took.
 */

export interface TemplateRunStats {
  /** Completed runs matched to this objective. */
  completedRuns: number
  averageDurationMs: number | null
  fastestMs: number | null
  slowestMs: number | null
}

export interface TemplateSummary {
  baseline: ObjectiveBaseline
  manualActions: number
  /** The command used for the plan and the Studio link; null when the needed record does not exist. */
  command: string | null
  objective: string | null
  plan: Plan | null
  planError: string | null
  approvalRequired: boolean
  runs: TemplateRunStats
}

/** A real record for the parameterised examples, so "Run in Studio" acts on something that exists. */
async function exampleRecords(db: Database): Promise<Record<ExampleRecord, string | null>> {
  const [order] = await db.select({ number: t.orders.number }).from(t.orders).where(eq(t.orders.status, "pending")).orderBy(asc(t.orders.createdAt)).limit(1)
  const [ticket] = await db
    .select({ number: t.supportTickets.number })
    .from(t.supportTickets)
    .where(inArray(t.supportTickets.status, ["open", "in_progress", "waiting", "resolved"]))
    .orderBy(asc(t.supportTickets.createdAt))
    .limit(1)
  return { pendingOrder: order?.number ?? null, unresolvedTicket: ticket?.number ?? null }
}

async function runStats(db: Database, patterns: string[], command: string | null, scopeUserId: string | null): Promise<TemplateRunStats> {
  const match = or(...patterns.map((pattern) => ilike(t.workflows.objective, pattern)), command ? sql`lower(trim(${t.workflows.command})) = lower(${command.trim()})` : undefined)
  const [row] = await db
    .select({
      runs: sql<number>`count(*)::int`,
      average: sql<number | null>`avg(${t.workflows.durationMs})::float`,
      fastest: sql<number | null>`min(${t.workflows.durationMs})`,
      slowest: sql<number | null>`max(${t.workflows.durationMs})`,
    })
    .from(t.workflows)
    .where(and(eq(t.workflows.status, "completed"), sql`${t.workflows.durationMs} is not null`, scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined, match))
  return { completedRuns: row?.runs ?? 0, averageDurationMs: row?.average ?? null, fastestMs: row?.fastest ?? null, slowestMs: row?.slowest ?? null }
}

/** ILIKE pattern for an exact objective: escapes the LIKE wildcards. */
function exact(objective: string): string {
  return objective.replace(/[\\%_]/g, (match) => `\\${match}`)
}

export async function templateSummaries(db: Database, now: Date, scopeUserId: string | null): Promise<TemplateSummary[]> {
  const records = await exampleRecords(db)
  return Promise.all(
    OBJECTIVE_BASELINES.map(async (baseline) => {
      const command = exampleCommand(baseline, records)
      // The plan is built from the template text even when no record exists, so the family still shows its tools.
      const intent = interpretWithRules(command ?? baseline.example.replace("{order}", "SO-10001").replace("{ticket}", "TCK-1001"))
      let plan: Plan | null = null
      let planError: string | null = null
      try {
        plan = buildPlan(intent, [], now).plan
      } catch (error) {
        planError = error instanceof PlanError ? error.message : "The planner could not build a plan for this example."
      }
      const patterns = baseline.objectivePatterns ?? [exact(intent.objective)]
      return {
        baseline,
        manualActions: manualActionCount(baseline),
        command,
        objective: intent.objective,
        plan,
        planError,
        approvalRequired: plan?.steps.some((step) => step.requiresConfirmation) ?? false,
        runs: await runStats(db, patterns, command, scopeUserId),
      }
    })
  )
}
