import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, dateBound, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

// Correlated subqueries name their tables explicitly. Drizzle prints columns without the table name in a
// single-table select list, so `${t.customers.id}` inside a subquery would bind to the inner table's id.
const stepCount = sql<number>`(select count(*)::int from "workflow_steps" ws where ws."workflow_id" = "workflows"."id")`
// Same rule as the Studio (features/intent/run-store.ts runProgress): a skipped step is progress only in a completed run.
const completedSteps = sql<number>`(select count(*)::int from "workflow_steps" ws where ws."workflow_id" = "workflows"."id" and (ws."status" = 'completed' or (ws."status" = 'skipped' and "workflows"."status" = 'completed')))`
const retries = sql<number>`(select coalesce(sum(greatest(ws."attempts" - 1, 0)), 0)::int from "workflow_steps" ws where ws."workflow_id" = "workflows"."id")`

const columns = {
  id: t.workflows.id,
  userId: t.workflows.userId,
  userName: t.users.name,
  userRole: t.users.roleId,
  command: t.workflows.command,
  objective: t.workflows.objective,
  status: t.workflows.status,
  riskLevel: t.workflows.riskLevel,
  interpreter: t.workflows.interpreter,
  simulateFailure: t.workflows.simulateFailure,
  durationMs: t.workflows.durationMs,
  createdAt: t.workflows.createdAt,
  startedAt: t.workflows.startedAt,
  completedAt: t.workflows.completedAt,
  steps: stepCount,
  completedSteps,
  retries,
}

export type WorkflowRecord = {
  id: string
  userId: string
  userName: string
  userRole: string
  command: string
  objective: string
  status: string
  riskLevel: string
  interpreter: string
  simulateFailure: boolean
  durationMs: number | null
  createdAt: Date
  startedAt: Date | null
  completedAt: Date | null
  steps: number
  completedSteps: number
  retries: number
}

export async function listWorkflows(db: Database, query: ParsedListQuery, scopeUserId: string | null): Promise<ListResult<WorkflowRecord>> {
  const status = allowed(filterValues(query, "status"), t.WORKFLOW_STATUSES)
  const from = dateBound(query, "from")
  const to = dateBound(query, "to")
  const filter = and(
    scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined,
    status.length ? inArray(t.workflows.status, status) : undefined,
    from ? gte(t.workflows.createdAt, from) : undefined,
    to ? lte(t.workflows.createdAt, to) : undefined,
    query.search?.trim() ? or(ilike(t.workflows.command, likeTerm(query.search)), ilike(t.workflows.id, likeTerm(query.search))) : undefined
  )
  const rows = await db
    .select(columns)
    .from(t.workflows)
    .innerJoin(t.users, eq(t.users.id, t.workflows.userId))
    .where(filter)
    .orderBy(...orderBy(query, { createdAt: t.workflows.createdAt, durationMs: t.workflows.durationMs, status: t.workflows.status }, [desc(t.workflows.createdAt)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.workflows).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getWorkflowDetail(db: Database, id: string) {
  const [workflow] = await db
    .select({ workflow: t.workflows, userName: t.users.name, userRole: t.users.roleId })
    .from(t.workflows)
    .innerJoin(t.users, eq(t.users.id, t.workflows.userId))
    .where(eq(t.workflows.id, id))
    .limit(1)
  if (!workflow) return null
  const steps = await db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, id)).orderBy(asc(t.workflowSteps.position))
  const logs = await db.select().from(t.executionLogs).where(eq(t.executionLogs.workflowId, id)).orderBy(asc(t.executionLogs.id)).limit(500)
  const confirmations = await db.select().from(t.confirmations).where(eq(t.confirmations.workflowId, id)).orderBy(asc(t.confirmations.requestedAt))
  return { ...workflow.workflow, userName: workflow.userName, userRole: workflow.userRole, steps, logs, confirmations }
}

export type WorkflowDetail = NonNullable<Awaited<ReturnType<typeof getWorkflowDetail>>>

export const AUDIT_FILTERS = ["status", "action", "user", "workflow", "source", "from", "to"] as const

export type AuditRecord = typeof t.auditLogs.$inferSelect & { userName: string | null }

export async function listAudit(db: Database, query: ParsedListQuery): Promise<ListResult<AuditRecord>> {
  const status = allowed(filterValues(query, "status"), t.AUDIT_STATUSES)
  const source = allowed(filterValues(query, "source"), t.AUDIT_SOURCES)
  const actions = filterValues(query, "action").filter((action) => /^[a-z_.]{1,60}$/.test(action))
  const users = filterValues(query, "user").slice(0, 20)
  const workflow = filterValues(query, "workflow")[0]
  const from = dateBound(query, "from")
  const to = dateBound(query, "to")
  const conditions: (SQL | undefined)[] = [
    status.length ? inArray(t.auditLogs.status, status) : undefined,
    source.length ? inArray(t.auditLogs.source, source) : undefined,
    actions.length ? or(...actions.map((action) => (action.endsWith(".") ? ilike(t.auditLogs.action, `${action}%`) : eq(t.auditLogs.action, action)))) : undefined,
    users.length ? inArray(t.auditLogs.userId, users) : undefined,
    workflow ? eq(t.auditLogs.workflowId, workflow) : undefined,
    from ? gte(t.auditLogs.createdAt, from) : undefined,
    to ? lte(t.auditLogs.createdAt, to) : undefined,
    query.search?.trim() ? or(ilike(t.auditLogs.action, likeTerm(query.search)), ilike(t.auditLogs.tool, likeTerm(query.search)), ilike(t.auditLogs.command, likeTerm(query.search)), ilike(t.auditLogs.workflowId, likeTerm(query.search))) : undefined,
  ]
  const filter = and(...conditions)
  const rows = await db
    .select({ entry: t.auditLogs, userName: t.users.name })
    .from(t.auditLogs)
    .leftJoin(t.users, eq(t.users.id, t.auditLogs.userId))
    .where(filter)
    .orderBy(desc(t.auditLogs.id))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.auditLogs).where(filter)
  return pageOf(
    rows.map((row) => ({ ...row.entry, userName: row.userName })),
    count?.value ?? 0,
    query
  )
}

export async function auditActions(db: Database): Promise<string[]> {
  const rows = await db.selectDistinct({ action: t.auditLogs.action }).from(t.auditLogs).orderBy(t.auditLogs.action)
  return rows.map((row) => row.action)
}
