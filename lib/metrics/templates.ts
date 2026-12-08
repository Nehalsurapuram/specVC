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
  /**
   * Measured user interactions per completed run: the command itself, plus
   * every approval decision, user retry and resume recorded for the run.
   */
  averageInteractions: number | null
  /** Tool executions per completed run (every attempt of every step, so retries count). */
  averageBackendActions: number | null
  /** Steps that failed, were retried automatically and then completed. */
  recoveredSteps: number
  /** Completed runs that had failed and were finished after a user retry. */
  recoveredRuns: number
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
      // Correlated subqueries are written with explicit aliases: Drizzle leaves column names unqualified in a one-table select.
      interactions: sql<number | null>`avg(1
        + (select count(*) from confirmations c where c.workflow_id = workflows.id and c.decided_at is not null)
        + (select count(*) from audit_logs a where a.workflow_id = workflows.id and a.action in ('workflow.retry_requested', 'workflow.paused')))::float`,
      backend: sql<number | null>`avg((select coalesce(sum(s.attempts), 0) from workflow_steps s where s.workflow_id = workflows.id))::float`,
      recoveredSteps: sql<number>`coalesce(sum((select count(*) from workflow_steps s where s.workflow_id = workflows.id and s.attempts > 1 and s.status = 'completed')), 0)::int`,
      recoveredRuns: sql<number>`(count(*) filter (where exists (select 1 from audit_logs a where a.workflow_id = workflows.id and a.action = 'workflow.retry_requested')))::int`,
    })
    .from(t.workflows)
    .where(and(eq(t.workflows.status, "completed"), sql`${t.workflows.durationMs} is not null`, scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined, match))
  return {
    completedRuns: row?.runs ?? 0,
    averageDurationMs: row?.average ?? null,
    fastestMs: row?.fastest ?? null,
    slowestMs: row?.slowest ?? null,
    averageInteractions: row?.interactions ?? null,
    averageBackendActions: row?.backend ?? null,
    recoveredSteps: row?.recoveredSteps ?? 0,
    recoveredRuns: row?.recoveredRuns ?? 0,
  }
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
        plan = buildPlan(intent, []).plan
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

/**
 * Every completed run in scope, as Execution History counts them. The
 * Efficiency tab measures only the completed runs that match one of its
 * listed objectives, so it states both numbers rather than leaving the
 * difference unexplained.
 */
export async function completedRunCount(db: Database, scopeUserId: string | null): Promise<number> {
  const [row] = await db
    .select({ runs: sql<number>`count(*)::int` })
    .from(t.workflows)
    .where(and(eq(t.workflows.status, "completed"), scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined))
  return row?.runs ?? 0
}
