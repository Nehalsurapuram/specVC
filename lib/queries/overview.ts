import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { expireStaleApprovals } from "@/lib/workflow/expiry"

import { countAll } from "./common"
import { topProducts } from "./inventory"
import { monthPeriod, REVENUE_STATUSES } from "./reports"

/**
 * Everything the Overview dashboard shows, computed from stored rows with SQL
 * aggregates. Nothing here is estimated or sampled: an empty table gives
 * zeros (or null where a ratio has no denominator), never a made-up number.
 */

export const OVERVIEW_RANGES = ["7d", "30d", "90d", "month"] as const
export type OverviewRange = (typeof OVERVIEW_RANGES)[number]

export function parseRange(value: string | string[] | undefined): OverviewRange {
  const raw = Array.isArray(value) ? value[0] : value
  return (OVERVIEW_RANGES as readonly string[]).includes(raw ?? "") ? (raw as OverviewRange) : "30d"
}

export interface OverviewPeriod {
  range: OverviewRange
  start: Date
  end: Date
  previousStart: Date
  previousEnd: Date
  label: string
  previousLabel: string
}

const DAY = 24 * 3600 * 1000

/**
 * The selected window and the equal-length window before it. Windows are
 * whole UTC days ending today (so "last 7 days" is today and the six days
 * before, as the list pages read `from`/`to`), and today is still running, so
 * the comparison window covers the same elapsed time. `month` is the month to
 * date, compared with the same span at the start of the previous month.
 */
export function overviewPeriod(range: OverviewRange, now: Date): OverviewPeriod {
  if (range === "month") {
    const month = monthPeriod(now)
    const previous = monthPeriod(now, -1)
    const span = now.getTime() - month.start.getTime()
    return { range, start: month.start, end: now, previousStart: previous.start, previousEnd: new Date(previous.start.getTime() + span), label: `${month.label} to date`, previousLabel: `Same days of ${previous.label}` }
  }
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)))
  const previousStart = new Date(start.getTime() - days * DAY)
  return { range, start, end: now, previousStart, previousEnd: new Date(previousStart.getTime() + (now.getTime() - start.getTime())), label: `Last ${days} days`, previousLabel: `The ${days} days before` }
}

/** Every UTC day (YYYY-MM-DD) from start to end inclusive. */
export function daysBetween(start: Date, end: Date): string[] {
  const days: string[] = []
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()))
  while (cursor.getTime() <= end.getTime()) {
    days.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return days
}

const dayOf = (column: AnyPgColumn) => sql<string>`to_char(date_trunc('day', ${column} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`

const revenueSum = sql<number>`coalesce(sum(case when ${inArray(t.orders.status, REVENUE_STATUSES)} then ${t.orders.totalCents} else 0 end), 0)::bigint`
const ordersIn = (start: Date, end: Date) => and(gte(t.orders.createdAt, start), lt(t.orders.createdAt, end))
const transactionsIn = (start: Date, end: Date) => and(gte(t.transactions.createdAt, start), lt(t.transactions.createdAt, end))

// ---------------------------------------------------------------------------
// Business KPIs
// ---------------------------------------------------------------------------

export interface PeriodTotals {
  revenueCents: number
  orders: number
  transactions: number
  failedTransactions: number
  /** failed / all transactions, or null when there were none. */
  failedRate: number | null
  ticketsOpened: number
}

async function periodTotals(db: Database, start: Date, end: Date): Promise<PeriodTotals> {
  const [orders] = await db.select({ revenue: revenueSum, orders: countAll }).from(t.orders).where(ordersIn(start, end))
  const [payments] = await db
    .select({ total: countAll, failed: sql<number>`count(*) filter (where ${t.transactions.status} = 'failed')::int` })
    .from(t.transactions)
    .where(transactionsIn(start, end))
  const [tickets] = await db
    .select({ value: countAll })
    .from(t.supportTickets)
    .where(and(gte(t.supportTickets.createdAt, start), lt(t.supportTickets.createdAt, end)))
  const total = payments?.total ?? 0
  const failed = payments?.failed ?? 0
  return {
    revenueCents: Number(orders?.revenue ?? 0),
    orders: orders?.orders ?? 0,
    transactions: total,
    failedTransactions: failed,
    failedRate: total ? failed / total : null,
    ticketsOpened: tickets?.value ?? 0,
  }
}

/**
 * The last seven calendar days (UTC) including today, as the Transactions
 * page reads `from`/`to`: from midnight six days ago to the end of today.
 */
export function lastSevenDays(now: Date): { from: Date; fromDay: string; toDay: string } {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6))
  return { from, fromDay: from.toISOString().slice(0, 10), toDay: now.toISOString().slice(0, 10) }
}

export interface Snapshot {
  unresolvedTickets: number
  lowStock: number
  outOfStock: number
  pendingOrders: number
  failedTransactions7d: number
}

async function snapshot(db: Database, now: Date): Promise<Snapshot> {
  const [tickets] = await db.select({ value: countAll }).from(t.supportTickets).where(inArray(t.supportTickets.status, ["open", "in_progress", "waiting"]))
  const [stock] = await db
    .select({
      out: sql<number>`count(*) filter (where ${t.inventory.onHand} - ${t.inventory.reserved} <= 0)::int`,
      low: sql<number>`count(*) filter (where ${t.inventory.onHand} - ${t.inventory.reserved} > 0 and ${t.inventory.onHand} - ${t.inventory.reserved} <= ${t.inventory.reorderPoint})::int`,
    })
    .from(t.inventory)
  const [pending] = await db.select({ value: countAll }).from(t.orders).where(eq(t.orders.status, "pending"))
  const [failed] = await db
    .select({ value: countAll })
    .from(t.transactions)
    .where(and(eq(t.transactions.status, "failed"), gte(t.transactions.createdAt, lastSevenDays(now).from)))
  return { unresolvedTickets: tickets?.value ?? 0, lowStock: stock?.low ?? 0, outOfStock: stock?.out ?? 0, pendingOrders: pending?.value ?? 0, failedTransactions7d: failed?.value ?? 0 }
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

export interface RevenueDay {
  day: string
  revenueCents: number
  /** Revenue on the matching day of the previous period. */
  previousCents: number
}

async function revenueByDay(db: Database, period: OverviewPeriod): Promise<RevenueDay[]> {
  const query = (start: Date, end: Date) =>
    db.select({ day: dayOf(t.orders.createdAt), revenue: revenueSum }).from(t.orders).where(ordersIn(start, end)).groupBy(sql`1`).orderBy(sql`1`)
  const [current, previous] = await Promise.all([query(period.start, period.end), query(period.previousStart, period.previousEnd)])
  const currentMap = new Map(current.map((row) => [row.day, Number(row.revenue)]))
  const previousMap = new Map(previous.map((row) => [row.day, Number(row.revenue)]))
  const previousDays = daysBetween(period.previousStart, period.previousEnd)
  return daysBetween(period.start, period.end).map((day, index) => ({ day, revenueCents: currentMap.get(day) ?? 0, previousCents: previousMap.get(previousDays[index] ?? "") ?? 0 }))
}

export type TransactionDay = { day: string } & Record<t.TransactionStatus, number>

async function transactionsByDay(db: Database, period: OverviewPeriod): Promise<TransactionDay[]> {
  const rows = await db
    .select({ day: dayOf(t.transactions.createdAt), status: t.transactions.status, count: countAll })
    .from(t.transactions)
    .where(transactionsIn(period.start, period.end))
    .groupBy(sql`1`, t.transactions.status)
  const byDay = new Map<string, TransactionDay>()
  for (const day of daysBetween(period.start, period.end)) byDay.set(day, { day, succeeded: 0, failed: 0, pending: 0, refunded: 0 })
  for (const row of rows) {
    const entry = byDay.get(row.day)
    if (entry && (t.TRANSACTION_STATUSES as readonly string[]).includes(row.status)) entry[row.status as t.TransactionStatus] = row.count
  }
  return [...byDay.values()]
}

async function orderStatusBreakdown(db: Database, period: OverviewPeriod): Promise<{ status: t.OrderStatus; count: number }[]> {
  const rows = await db.select({ status: t.orders.status, count: countAll }).from(t.orders).where(ordersIn(period.start, period.end)).groupBy(t.orders.status)
  const counts = new Map(rows.map((row) => [row.status, row.count]))
  return t.ORDER_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 }))
}

export interface TopProduct {
  id: string
  name: string
  sku: string
  unitsSold: number
  revenueCents: number
  previousRevenueCents: number
}

async function topProductsWithPrevious(db: Database, period: OverviewPeriod): Promise<TopProduct[]> {
  const current = await topProducts(db, period.start, new Date(period.end.getTime() - 1), 5)
  if (!current.length) return []
  const previous = await topProducts(db, period.previousStart, new Date(period.previousEnd.getTime() - 1), 5, current.map((product) => product.id))
  const previousMap = new Map(previous.map((product) => [product.id, product.revenueCents]))
  return current.map((product) => ({ id: product.id, name: product.name, sku: product.sku, unitsSold: product.unitsSold, revenueCents: product.revenueCents, previousRevenueCents: previousMap.get(product.id) ?? 0 }))
}

// ---------------------------------------------------------------------------
// Workflow metrics (real rows in workflows / workflow_steps only)
// ---------------------------------------------------------------------------

export interface WorkflowMetrics {
  /** Runs created in the range. */
  runs: number
  completed: number
  /** Runs that reached an end state after executing: completed, failed, cancelled, rolled back. */
  finished: number
  completionRate: number | null
  averageDurationMs: number | null
  /** Steps that needed more than one attempt and then completed. */
  retriesRecovered: number
  denied: number
  /** Runs waiting for an approval right now (not limited to the range). */
  awaitingApproval: number
  /** All runs ever in scope, to tell "no runs yet" from "none in this range". */
  runsAllTime: number
}

const FINISHED = ["completed", "failed", "cancelled", "rolled_back"]

/**
 * Workflow figures for the Overview. `runsSince` is presentation mode: only runs
 * started after it are counted (earlier test runs are hidden from the dashboard
 * only; Execution History and the audit trail keep every run).
 */
export async function workflowMetrics(db: Database, period: OverviewPeriod, scopeUserId: string | null, runsSince: Date | null = null): Promise<WorkflowMetrics> {
  // Approvals nobody decided in time are closed first, so "awaiting approval" counts only live ones.
  await expireStaleApprovals(db, new Date(), { userId: scopeUserId })
  const scope = and(scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined, runsSince ? gte(t.workflows.createdAt, runsSince) : undefined)
  const inRange = and(scope, gte(t.workflows.createdAt, period.start), lt(t.workflows.createdAt, period.end))
  const [totals] = await db
    .select({
      runs: countAll,
      completed: sql<number>`count(*) filter (where ${t.workflows.status} = 'completed')::int`,
      finished: sql<number>`count(*) filter (where ${inArray(t.workflows.status, FINISHED)})::int`,
      denied: sql<number>`count(*) filter (where ${t.workflows.status} = 'denied')::int`,
      averageDuration: sql<number | null>`avg(${t.workflows.durationMs}) filter (where ${t.workflows.status} = 'completed' and ${t.workflows.durationMs} is not null)::float`,
    })
    .from(t.workflows)
    .where(inRange)
  const [recovered] = await db
    .select({ value: countAll })
    .from(t.workflowSteps)
    .innerJoin(t.workflows, eq(t.workflows.id, t.workflowSteps.workflowId))
    .where(and(inRange, sql`${t.workflowSteps.attempts} > 1`, eq(t.workflowSteps.status, "completed")))
  const [awaiting] = await db.select({ value: countAll }).from(t.workflows).where(and(scope, eq(t.workflows.status, "awaiting_approval")))
  const [allTime] = await db.select({ value: countAll }).from(t.workflows).where(scope)
  const finished = totals?.finished ?? 0
  const completed = totals?.completed ?? 0
  return {
    runs: totals?.runs ?? 0,
    completed,
    finished,
    completionRate: finished ? completed / finished : null,
    averageDurationMs: totals?.averageDuration ?? null,
    retriesRecovered: recovered?.value ?? 0,
    denied: totals?.denied ?? 0,
    awaitingApproval: awaiting?.value ?? 0,
    runsAllTime: allTime?.value ?? 0,
  }
}

export interface RecentRun {
  id: string
  command: string
  status: string
  createdAt: Date
  userName: string
  /** "rules" or "llm:<provider>:<model>": which interpreter read the command. */
  interpreter: string
}

export async function recentRuns(db: Database, scopeUserId: string | null, limit = 6, runsSince: Date | null = null): Promise<RecentRun[]> {
  return db
    .select({ id: t.workflows.id, command: t.workflows.command, status: t.workflows.status, createdAt: t.workflows.createdAt, userName: t.users.name, interpreter: t.workflows.interpreter })
    .from(t.workflows)
    .innerJoin(t.users, eq(t.users.id, t.workflows.userId))
    .where(and(scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined, runsSince ? gte(t.workflows.createdAt, runsSince) : undefined))
    .orderBy(desc(t.workflows.createdAt))
    .limit(limit)
}

// ---------------------------------------------------------------------------
// Everything for the page
// ---------------------------------------------------------------------------

export interface OverviewData {
  period: OverviewPeriod
  current: PeriodTotals
  previous: PeriodTotals
  snapshot: Snapshot
  revenueByDay: RevenueDay[]
  transactionsByDay: TransactionDay[]
  orderStatuses: { status: t.OrderStatus; count: number }[]
  topProducts: TopProduct[]
  workflows: WorkflowMetrics
  recent: RecentRun[]
}

export async function overviewData(db: Database, range: OverviewRange, now: Date, scopeUserId: string | null): Promise<OverviewData> {
  const period = overviewPeriod(range, now)
  const [current, previous, snap, revenue, transactions, orderStatuses, products, workflows, recent] = await Promise.all([
    periodTotals(db, period.start, period.end),
    periodTotals(db, period.previousStart, period.previousEnd),
    snapshot(db, now),
    revenueByDay(db, period),
    transactionsByDay(db, period),
    orderStatusBreakdown(db, period),
    topProductsWithPrevious(db, period),
    workflowMetrics(db, period, scopeUserId),
    recentRuns(db, scopeUserId),
  ])
  return { period, current, previous, snapshot: snap, revenueByDay: revenue, transactionsByDay: transactions, orderStatuses, topProducts: products, workflows, recent }
}

export { REVENUE_STATUSES }
