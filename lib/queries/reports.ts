import { and, desc, eq, gte, lt, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { countAll, offset, pageOf, type ListResult, type ParsedListQuery } from "./common"
import { topProducts } from "./inventory"

const creator = alias(t.users, "creator")

export type ReportRecord = {
  id: string
  title: string
  type: string
  periodStart: Date
  periodEnd: Date
  summary: string
  data: unknown
  createdBy: string
  createdByName: string
  workflowId: string | null
  createdAt: Date
}

const columns = {
  id: t.reports.id,
  title: t.reports.title,
  type: t.reports.type,
  periodStart: t.reports.periodStart,
  periodEnd: t.reports.periodEnd,
  summary: t.reports.summary,
  data: t.reports.data,
  createdBy: t.reports.createdBy,
  createdByName: creator.name,
  workflowId: t.reports.workflowId,
  createdAt: t.reports.createdAt,
}

export async function listReports(db: Database, query: ParsedListQuery): Promise<ListResult<ReportRecord>> {
  const rows = await db.select(columns).from(t.reports).innerJoin(creator, eq(creator.id, t.reports.createdBy)).orderBy(desc(t.reports.createdAt)).limit(query.pageSize).offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.reports)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getReport(db: Database, id: string): Promise<ReportRecord | null> {
  const [row] = await db.select(columns).from(t.reports).innerJoin(creator, eq(creator.id, t.reports.createdBy)).where(eq(t.reports.id, id)).limit(1)
  return row ?? null
}

/** The calendar month containing `date` (UTC), or the one before it with `offsetMonths: -1`. */
export function monthPeriod(date: Date, offsetMonths = 0): { start: Date; end: Date; label: string } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offsetMonths, 1))
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  return { start, end, label: start.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) }
}

export interface SalesReportData {
  period: { start: string; end: string; label: string }
  revenueCents: number
  previousRevenueCents: number
  revenueChange: number | null
  orders: number
  averageOrderCents: number
  failedOrders: number
  cancelledOrders: number
  refundsCents: number
  failedPayments: number
  paymentSuccessRate: number | null
  byChannel: { channel: string; orders: number; revenueCents: number }[]
  byDay: { day: string; orders: number; revenueCents: number }[]
  topProducts: { name: string; sku: string; unitsSold: number; revenueCents: number }[]
  /** For the month to date: the share of the month that has elapsed. */
  partial: boolean
}

const REVENUE_STATUSES = ["processing", "shipped", "delivered"]

/** Sales figures for a period, from orders and transactions. Every number is a SQL aggregate. */
export async function salesReport(db: Database, start: Date, end: Date, label: string, now: Date): Promise<SalesReportData> {
  const inPeriod = and(gte(t.orders.createdAt, start), lt(t.orders.createdAt, end))
  const revenue = sql<number>`coalesce(sum(case when ${t.orders.status} in ('processing','shipped','delivered') then ${t.orders.totalCents} else 0 end), 0)::int`
  const counted = sql<number>`count(*) filter (where ${t.orders.status} in ('processing','shipped','delivered'))::int`
  const [totals] = await db
    .select({
      revenue,
      orders: counted,
      failed: sql<number>`count(*) filter (where ${t.orders.status} = 'failed')::int`,
      cancelled: sql<number>`count(*) filter (where ${t.orders.status} = 'cancelled')::int`,
    })
    .from(t.orders)
    .where(inPeriod)
  const previousStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1))
  const span = Math.min(end.getTime(), now.getTime()) - start.getTime()
  const [previous] = await db
    .select({ revenue })
    .from(t.orders)
    .where(and(gte(t.orders.createdAt, previousStart), lt(t.orders.createdAt, new Date(previousStart.getTime() + Math.max(span, 0)))))
  const [payments] = await db
    .select({
      refunds: sql<number>`coalesce(sum(${t.transactions.amountCents}) filter (where ${t.transactions.type} = 'refund' or ${t.transactions.status} = 'refunded'), 0)::int`,
      failed: sql<number>`count(*) filter (where ${t.transactions.status} = 'failed')::int`,
      succeeded: sql<number>`count(*) filter (where ${t.transactions.status} = 'succeeded')::int`,
    })
    .from(t.transactions)
    .where(and(gte(t.transactions.createdAt, start), lt(t.transactions.createdAt, end)))
  const byChannel = await db.select({ channel: t.orders.channel, orders: counted, revenueCents: revenue }).from(t.orders).where(inPeriod).groupBy(t.orders.channel).orderBy(desc(revenue))
  const byDay = await db
    .select({ day: sql<string>`to_char(date_trunc('day', ${t.orders.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`, orders: counted, revenueCents: revenue })
    .from(t.orders)
    .where(inPeriod)
    .groupBy(sql`1`)
    .orderBy(sql`1`)
  const products = await topProducts(db, start, new Date(end.getTime() - 1), 5)
  const revenueCents = totals?.revenue ?? 0
  const orders = totals?.orders ?? 0
  const attempts = (payments?.failed ?? 0) + (payments?.succeeded ?? 0)
  const previousRevenueCents = previous?.revenue ?? 0
  return {
    period: { start: start.toISOString(), end: end.toISOString(), label },
    revenueCents,
    previousRevenueCents,
    revenueChange: previousRevenueCents > 0 ? (revenueCents - previousRevenueCents) / previousRevenueCents : null,
    orders,
    averageOrderCents: orders ? Math.round(revenueCents / orders) : 0,
    failedOrders: totals?.failed ?? 0,
    cancelledOrders: totals?.cancelled ?? 0,
    refundsCents: payments?.refunds ?? 0,
    failedPayments: payments?.failed ?? 0,
    paymentSuccessRate: attempts ? (payments?.succeeded ?? 0) / attempts : null,
    byChannel,
    byDay,
    topProducts: products.map(({ name, sku, unitsSold, revenueCents: productRevenue }) => ({ name, sku, unitsSold, revenueCents: productRevenue })),
    partial: end.getTime() > now.getTime(),
  }
}

export { REVENUE_STATUSES }

/** Problems that make a stored sales report unsafe to export: missing sections or totals that do not add up. */
export function reportProblems(data: unknown): string[] {
  if (!data || typeof data !== "object") return ["The report has no stored figures."]
  const value = data as Partial<SalesReportData>
  const problems: string[] = []
  if (typeof value.revenueCents !== "number" || typeof value.orders !== "number") problems.push("Revenue or order totals are missing.")
  if (!Array.isArray(value.byDay) || !Array.isArray(value.byChannel) || !Array.isArray(value.topProducts)) problems.push("A breakdown section is missing.")
  if (problems.length) return problems
  const dayRevenue = value.byDay!.reduce((sum, row) => sum + row.revenueCents, 0)
  const dayOrders = value.byDay!.reduce((sum, row) => sum + row.orders, 0)
  const channelRevenue = value.byChannel!.reduce((sum, row) => sum + row.revenueCents, 0)
  if (dayRevenue !== value.revenueCents) problems.push(`Daily revenue adds up to ${dayRevenue} cents, not the stored total of ${value.revenueCents}.`)
  if (dayOrders !== value.orders) problems.push(`Daily orders add up to ${dayOrders}, not the stored total of ${value.orders}.`)
  if (channelRevenue !== value.revenueCents) problems.push(`Channel revenue adds up to ${channelRevenue} cents, not the stored total of ${value.revenueCents}.`)
  return problems
}

const usd = (cents: number) => (cents / 100).toFixed(2)

/**
 * A stored monthly sales report as CSV rows (header first): one table with a
 * Section column, so the summary, channels, days and top products open as a
 * single sheet. Figures come from the stored report, never recomputed.
 */
export function reportCsvRows(report: Pick<ReportRecord, "title" | "data">): string[][] {
  const data = report.data as SalesReportData
  const rows: string[][] = [["Section", "Item", "Orders", "Units", "Revenue (USD)", "Value"]]
  const summary = (item: string, value: string, orders = "", revenue = "") => rows.push(["Summary", item, orders, "", revenue, value])
  summary("Report", report.title)
  summary("Period", data.period.label)
  summary("Revenue", usd(data.revenueCents), String(data.orders), usd(data.revenueCents))
  summary("Average order (USD)", usd(data.averageOrderCents))
  summary("Previous period revenue (USD)", usd(data.previousRevenueCents))
  summary("Revenue change", data.revenueChange === null ? "n/a" : `${(data.revenueChange * 100).toFixed(1)}%`)
  summary("Failed orders", String(data.failedOrders))
  summary("Cancelled orders", String(data.cancelledOrders))
  summary("Refunds (USD)", usd(data.refundsCents))
  summary("Failed payments", String(data.failedPayments))
  summary("Payment success rate", data.paymentSuccessRate === null ? "n/a" : `${(data.paymentSuccessRate * 100).toFixed(1)}%`)
  summary("Month to date", data.partial ? "yes" : "no")
  for (const row of data.byChannel) rows.push(["Channel", row.channel, String(row.orders), "", usd(row.revenueCents), ""])
  for (const row of data.byDay) rows.push(["Day", row.day, String(row.orders), "", usd(row.revenueCents), ""])
  for (const row of data.topProducts) rows.push(["Top product", `${row.name} (${row.sku})`, "", String(row.unitsSold), usd(row.revenueCents), ""])
  return rows
}

export function reportFilename(report: Pick<ReportRecord, "id" | "periodStart">): string {
  return `sales-report-${new Date(report.periodStart).toISOString().slice(0, 7)}-${report.id.replace(/[^A-Za-z0-9_-]/g, "")}.csv`
}
