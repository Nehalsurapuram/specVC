import { and, asc, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { lowStockItems } from "./inventory"
import { overviewPeriod, recentRuns, workflowMetrics, type OverviewRange, type RecentRun, type WorkflowMetrics } from "./overview"
import { REVENUE_STATUSES } from "./reports"

/**
 * Data for the Overview in its original Chronicle layout (hero revenue card,
 * hourly orders, payment health, four small cards, needs-attention list and an
 * activity heatmap). Every figure is an SQL aggregate over stored rows.
 */

const DAY = 86_400_000
const revenueOrder = inArray(t.orders.status, [...REVENUE_STATUSES])

function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}
function monthStart(date: Date, offset = 0) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1))
}
const isoDay = (date: Date) => date.toISOString().slice(0, 10)
const monthKey = (date: Date) => date.toISOString().slice(0, 7)

async function revenueBetween(db: Database, from: Date, to: Date) {
  const [row] = await db
    .select({ cents: sql<number>`coalesce(sum(${t.orders.totalCents}), 0)::float`, orders: count() })
    .from(t.orders)
    .where(and(revenueOrder, gte(t.orders.createdAt, from), lt(t.orders.createdAt, to)))
  return { cents: row?.cents ?? 0, orders: row?.orders ?? 0 }
}

export interface DashboardData {
  now: string
  range: OverviewRange
  rangeLabel: string
  header: { activeCustomers: number; ordersToday: number; openTickets: number }
  revenue: {
    month: string
    soFarCents: number
    lastMonthSameDaysCents: number
    lastMonthCents: number
    monthBeforeCents: number
    firstMonth: string
    firstMonthCents: number
    ordersThisMonth: number
    refundsCents: number
    failedCents: number
    history: { month: string; cents: number }[]
    channels: { channel: string; orders: number; cents: number; share: number }[]
  }
  /** Revenue per UTC day for the last 30 complete days (today, still running, is left out), each with the day 30 days earlier. */
  revenueDaily: { day: string; cents: number; previousCents: number }[]
  ordersByHour: { label: string; current: number; previous: number }[]
  payments: {
    rate: number | null
    previousRate: number | null
    rows: { status: "succeeded" | "failed" | "refunded" | "pending"; count: number; cents: number }[]
  }
  tickets: { open: number; urgent: number; high: number; weekly: { label: string; title: string; value: number }[]; thisWeek: number; lastWeek: number }
  ordersDaily: { day: string; value: number }[]
  ordersLast7: number
  ordersPrior7: number
  workflows: WorkflowMetrics & { daily: { day: string; value: number }[] }
  stock: { products: number; ok: number; low: number; out: number; withoutTask: number }
  attention: { id: string; name: string; sku: string; category: string; available: number; reorderPoint: number; state: string; openRestockTasks: number }[]
  heatmap: { values: number[][]; total: number; weekdayShare: number | null }
  recent: RecentRun[]
  /** Presentation mode: workflow widgets count only runs started at or after this time (ISO). */
  runsSince: string | null
}

export const HEATMAP_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const
/** Two-hour blocks across the working day the orders arrive in (UTC). */
export const HEATMAP_HOURS = ["6–8", "8–10", "10–12", "12–14", "14–16", "16–18", "18–20", "20–22"] as const

export async function dashboardData(db: Database, range: OverviewRange, now: Date, scopeUserId: string | null, options: { runsSince?: Date | null } = {}): Promise<DashboardData> {
  // A start time ahead of the server's clock (browser clock skew) counts from now.
  const runsSince = options.runsSince ? new Date(Math.min(options.runsSince.getTime(), now.getTime())) : null
  const today = startOfUtcDay(now)
  const thisMonth = monthStart(now)
  const lastMonth = monthStart(now, -1)
  const monthBefore = monthStart(now, -2)
  const firstMonth = monthStart(now, -6)
  const elapsed = now.getTime() - thisMonth.getTime()
  const period = overviewPeriod(range, now)

  const [
    soFar,
    lastSame,
    lastFull,
    beforeFull,
    first,
    history,
    channels,
    moneyOut,
    hours,
    paymentRows,
    previousPayments,
    ticketCounts,
    ticketWeeks,
    ordersDaily,
    customers,
    stock,
    attention,
    heat,
    metrics,
    runsDaily,
    recent,
    revenueDays,
  ] = await Promise.all([
    revenueBetween(db, thisMonth, now),
    revenueBetween(db, lastMonth, new Date(lastMonth.getTime() + elapsed)),
    revenueBetween(db, lastMonth, thisMonth),
    revenueBetween(db, monthBefore, lastMonth),
    revenueBetween(db, firstMonth, monthStart(now, -5)),
    db
      .select({ month: sql<string>`to_char(${t.orders.createdAt} at time zone 'UTC', 'YYYY-MM')`, cents: sql<number>`sum(${t.orders.totalCents})::float` })
      .from(t.orders)
      .where(and(revenueOrder, gte(t.orders.createdAt, firstMonth), lt(t.orders.createdAt, thisMonth)))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db
      .select({ channel: t.orders.channel, orders: count(), cents: sql<number>`sum(${t.orders.totalCents})::float` })
      .from(t.orders)
      .where(and(revenueOrder, gte(t.orders.createdAt, thisMonth)))
      .groupBy(t.orders.channel)
      .orderBy(sql`3 desc`),
    db
      .select({
        refunds: sql<number>`coalesce(sum(${t.transactions.amountCents}) filter (where ${t.transactions.status} = 'refunded' or ${t.transactions.type} = 'refund'), 0)::float`,
        failed: sql<number>`coalesce(sum(${t.transactions.amountCents}) filter (where ${t.transactions.status} = 'failed'), 0)::float`,
      })
      .from(t.transactions)
      .where(gte(t.transactions.createdAt, thisMonth)),
    db
      .select({ hour: sql<string>`to_char(date_trunc('hour', ${t.orders.createdAt}), 'YYYY-MM-DD"T"HH24')`, value: count() })
      .from(t.orders)
      .where(gte(t.orders.createdAt, new Date(now.getTime() - 48 * 3_600_000)))
      .groupBy(sql`1`),
    db
      .select({ status: t.transactions.status, count: count(), cents: sql<number>`sum(${t.transactions.amountCents})::float` })
      .from(t.transactions)
      .where(and(eq(t.transactions.type, "payment"), gte(t.transactions.createdAt, thisMonth)))
      .groupBy(t.transactions.status),
    db
      .select({ succeeded: sql<number>`count(*) filter (where ${t.transactions.status} = 'succeeded')::int`, failed: sql<number>`count(*) filter (where ${t.transactions.status} = 'failed')::int` })
      .from(t.transactions)
      .where(and(eq(t.transactions.type, "payment"), gte(t.transactions.createdAt, lastMonth), lt(t.transactions.createdAt, thisMonth))),
    db
      .select({
        open: sql<number>`count(*) filter (where ${inArray(t.supportTickets.status, ["open", "in_progress", "waiting"])})::int`,
        urgent: sql<number>`count(*) filter (where ${inArray(t.supportTickets.status, ["open", "in_progress", "waiting"])} and ${t.supportTickets.priority} = 'urgent')::int`,
        high: sql<number>`count(*) filter (where ${inArray(t.supportTickets.status, ["open", "in_progress", "waiting"])} and ${t.supportTickets.priority} = 'high')::int`,
      })
      .from(t.supportTickets),
    db
      .select({ week: sql<string>`to_char(date_trunc('week', ${t.supportTickets.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`, value: count() })
      .from(t.supportTickets)
      .where(gte(t.supportTickets.createdAt, new Date(today.getTime() - 63 * DAY)))
      .groupBy(sql`1`),
    db
      .select({ day: sql<string>`to_char(${t.orders.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, value: count() })
      .from(t.orders)
      .where(gte(t.orders.createdAt, new Date(today.getTime() - 13 * DAY)))
      .groupBy(sql`1`),
    db.select({ value: count() }).from(t.customers).where(eq(t.customers.status, "active")),
    db
      .select({
        products: count(),
        out: sql<number>`count(*) filter (where ${t.inventory.onHand} - ${t.inventory.reserved} <= 0)::int`,
        low: sql<number>`count(*) filter (where ${t.inventory.onHand} - ${t.inventory.reserved} > 0 and ${t.inventory.onHand} - ${t.inventory.reserved} <= ${t.inventory.reorderPoint})::int`,
      })
      .from(t.inventory),
    lowStockItems(db, { limit: 50 }),
    db
      .select({ dow: sql<number>`extract(isodow from ${t.orders.createdAt} at time zone 'UTC')::int`, hour: sql<number>`extract(hour from ${t.orders.createdAt} at time zone 'UTC')::int`, value: count() })
      .from(t.orders)
      .where(gte(t.orders.createdAt, new Date(today.getTime() - 27 * DAY)))
      .groupBy(sql`1`, sql`2`),
    workflowMetrics(db, period, scopeUserId, runsSince),
    db
      .select({ day: sql<string>`to_char(${t.workflows.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, value: count() })
      .from(t.workflows)
      .where(and(scopeUserId ? eq(t.workflows.userId, scopeUserId) : undefined, gte(t.workflows.createdAt, new Date(today.getTime() - 6 * DAY)), runsSince ? gte(t.workflows.createdAt, runsSince) : undefined))
      .groupBy(sql`1`)
      .orderBy(asc(sql`1`)),
    recentRuns(db, scopeUserId, 5, runsSince),
    db
      .select({ day: sql<string>`to_char(${t.orders.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, cents: sql<number>`sum(${t.orders.totalCents})::float` })
      .from(t.orders)
      .where(and(revenueOrder, gte(t.orders.createdAt, new Date(today.getTime() - 60 * DAY)), lt(t.orders.createdAt, today)))
      .groupBy(sql`1`),
  ])

  // Revenue history: every month from the first one shown, zero when there were no orders.
  const historyMap = new Map(history.map((row) => [row.month, row.cents]))
  const months = Array.from({ length: 6 }, (_, index) => monthKey(monthStart(now, index - 6)))
  const channelTotal = channels.reduce((sum, row) => sum + row.cents, 0)

  // Orders per hour: the last 24 full-or-current hours against the 24 before.
  const hourMap = new Map(hours.map((row) => [row.hour, row.value]))
  const hourKey = (date: Date) => date.toISOString().slice(0, 13)
  const currentHour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000)
  const ordersByHour = Array.from({ length: 24 }, (_, index) => {
    const at = new Date(currentHour.getTime() - (23 - index) * 3_600_000)
    const ago = 23 - index
    return { label: ago === 0 ? "This hour" : `${ago}h ago`, current: hourMap.get(hourKey(at)) ?? 0, previous: hourMap.get(hourKey(new Date(at.getTime() - 24 * 3_600_000))) ?? 0 }
  })

  const paymentStatuses = ["succeeded", "failed", "refunded", "pending"] as const
  const paymentMap = new Map(paymentRows.map((row) => [row.status, row]))
  const succeeded = paymentMap.get("succeeded")?.count ?? 0
  const failed = paymentMap.get("failed")?.count ?? 0
  const prev = previousPayments[0]

  // Tickets per week (Monday start), last 8 weeks including this one.
  const weekMap = new Map(ticketWeeks.map((row) => [row.week, row.value]))
  const mondayOffset = (today.getUTCDay() + 6) % 7
  const thisMonday = new Date(today.getTime() - mondayOffset * DAY)
  const weekly = Array.from({ length: 8 }, (_, index) => {
    const start = new Date(thisMonday.getTime() - (7 - index) * 7 * DAY)
    const label = start.toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" })
    return { label, title: `Week of ${label}`, value: weekMap.get(isoDay(start)) ?? 0 }
  })

  const dayMap = new Map(ordersDaily.map((row) => [row.day, row.value]))
  const days = Array.from({ length: 14 }, (_, index) => isoDay(new Date(today.getTime() - (13 - index) * DAY)))
  const runMap = new Map(runsDaily.map((row) => [row.day, row.value]))

  const values = HEATMAP_DAYS.map(() => HEATMAP_HOURS.map(() => 0))
  for (const cell of heat) {
    const block = Math.floor((cell.hour - 6) / 2)
    if (block >= 0 && block < HEATMAP_HOURS.length) values[cell.dow - 1][block] += cell.value
  }
  const heatTotal = values.flat().reduce((sum, value) => sum + value, 0)
  const weekday = values.slice(0, 5).flat().reduce((sum, value) => sum + value, 0)

  const revenueDayMap = new Map(revenueDays.map((row) => [row.day, row.cents]))
  const revenueDaily = Array.from({ length: 30 }, (_, index) => {
    const at = new Date(today.getTime() - (30 - index) * DAY)
    return { day: isoDay(at), cents: revenueDayMap.get(isoDay(at)) ?? 0, previousCents: revenueDayMap.get(isoDay(new Date(at.getTime() - 30 * DAY))) ?? 0 }
  })

  const stockRow = stock[0]
  const productCount = stockRow?.products ?? 0

  return {
    now: now.toISOString(),
    range,
    rangeLabel: period.label,
    header: {
      activeCustomers: customers[0]?.value ?? 0,
      ordersToday: dayMap.get(isoDay(today)) ?? 0,
      openTickets: ticketCounts[0]?.open ?? 0,
    },
    revenue: {
      month: monthKey(thisMonth),
      soFarCents: soFar.cents,
      lastMonthSameDaysCents: lastSame.cents,
      lastMonthCents: lastFull.cents,
      monthBeforeCents: beforeFull.cents,
      firstMonth: monthKey(firstMonth),
      firstMonthCents: first.cents,
      ordersThisMonth: soFar.orders,
      refundsCents: moneyOut[0]?.refunds ?? 0,
      failedCents: moneyOut[0]?.failed ?? 0,
      history: months.map((month) => ({ month, cents: historyMap.get(month) ?? 0 })),
      channels: channels.map((row) => ({ channel: row.channel, orders: row.orders, cents: row.cents, share: channelTotal ? row.cents / channelTotal : 0 })),
    },
    revenueDaily,
    ordersByHour,
    payments: {
      rate: succeeded + failed ? succeeded / (succeeded + failed) : null,
      previousRate: prev && prev.succeeded + prev.failed ? prev.succeeded / (prev.succeeded + prev.failed) : null,
      rows: paymentStatuses.map((status) => ({ status, count: paymentMap.get(status)?.count ?? 0, cents: paymentMap.get(status)?.cents ?? 0 })),
    },
    tickets: {
      open: ticketCounts[0]?.open ?? 0,
      urgent: ticketCounts[0]?.urgent ?? 0,
      high: ticketCounts[0]?.high ?? 0,
      weekly,
      thisWeek: weekly[7].value,
      lastWeek: weekly[6].value,
    },
    ordersDaily: days.slice(7).map((day) => ({ day, value: dayMap.get(day) ?? 0 })),
    ordersLast7: days.slice(7).reduce((sum, day) => sum + (dayMap.get(day) ?? 0), 0),
    ordersPrior7: days.slice(0, 7).reduce((sum, day) => sum + (dayMap.get(day) ?? 0), 0),
    workflows: { ...metrics, daily: Array.from({ length: 7 }, (_, index) => isoDay(new Date(today.getTime() - (6 - index) * DAY))).map((day) => ({ day, value: runMap.get(day) ?? 0 })) },
    stock: {
      products: productCount,
      out: stockRow?.out ?? 0,
      low: stockRow?.low ?? 0,
      ok: productCount - (stockRow?.out ?? 0) - (stockRow?.low ?? 0),
      withoutTask: attention.filter((item) => item.openRestockTasks === 0).length,
    },
    attention: attention.slice(0, 6).map((item) => ({ id: item.id, name: item.name, sku: item.sku, category: item.category, available: item.available, reorderPoint: item.reorderPoint, state: item.stockState, openRestockTasks: item.openRestockTasks })),
    heatmap: { values, total: heatTotal, weekdayShare: heatTotal ? weekday / heatTotal : null },
    recent,
    runsSince: runsSince?.toISOString() ?? null,
  }
}

export interface LatestTransaction {
  id: string
  reference: string
  type: string
  status: string
  method: string
  amountCents: number
  createdAt: string
  customer: string
}

/** The newest transactions, for the Overview. Callers check transactions:read first. */
export async function latestTransactions(db: Database, limit = 4): Promise<LatestTransaction[]> {
  const rows = await db
    .select({
      id: t.transactions.id,
      reference: t.transactions.reference,
      type: t.transactions.type,
      status: t.transactions.status,
      method: t.transactions.method,
      amountCents: t.transactions.amountCents,
      createdAt: t.transactions.createdAt,
      customer: t.customers.name,
    })
    .from(t.transactions)
    .innerJoin(t.customers, eq(t.customers.id, t.transactions.customerId))
    .orderBy(desc(t.transactions.createdAt))
    .limit(limit)
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
}
