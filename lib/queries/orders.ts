import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, dateBound, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

export const ORDER_FILTERS = ["status", "channel", "from", "to", "customer"] as const

const columns = {
  id: t.orders.id,
  number: t.orders.number,
  customerId: t.orders.customerId,
  customerName: t.customers.name,
  customerCompany: t.customers.company,
  status: t.orders.status,
  channel: t.orders.channel,
  totalCents: t.orders.totalCents,
  currency: t.orders.currency,
  itemCount: t.orders.itemCount,
  failureReason: t.orders.failureReason,
  shippingCountry: t.orders.shippingCountry,
  createdAt: t.orders.createdAt,
  updatedAt: t.orders.updatedAt,
}

export type OrderRecord = {
  id: string
  number: string
  customerId: string
  customerName: string
  customerCompany: string
  status: string
  channel: string
  totalCents: number
  currency: string
  itemCount: number
  failureReason: string | null
  shippingCountry: string
  createdAt: Date
  updatedAt: Date
}

export type OrderDetail = OrderRecord & {
  items: { id: string; productId: string; productName: string; sku: string; quantity: number; unitPriceCents: number }[]
  payments: { id: string; reference: string; status: string; amountCents: number; failureCode: string | null; failureReason: string | null; createdAt: Date }[]
}

function where(query: ParsedListQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  const status = allowed(filterValues(query, "status"), t.ORDER_STATUSES)
  const channel = allowed(filterValues(query, "channel"), t.ORDER_CHANNELS)
  if (status.length) conditions.push(inArray(t.orders.status, status))
  if (channel.length) conditions.push(inArray(t.orders.channel, channel))
  const ids = filterValues(query, "ids")
  if (ids.length) conditions.push(inArray(t.orders.id, ids.slice(0, 200)))
  const customer = filterValues(query, "customer")[0]
  if (customer) conditions.push(eq(t.orders.customerId, customer))
  const from = dateBound(query, "from")
  const to = dateBound(query, "to")
  if (from) conditions.push(gte(t.orders.createdAt, from))
  if (to) conditions.push(lte(t.orders.createdAt, to))
  if (query.search?.trim()) {
    const term = likeTerm(query.search)
    conditions.push(or(ilike(t.orders.number, term), ilike(t.customers.name, term), ilike(t.customers.company, term)))
  }
  return and(...conditions)
}

export async function listOrders(db: Database, query: ParsedListQuery): Promise<ListResult<OrderRecord>> {
  const filter = where(query)
  const rows = await db
    .select(columns)
    .from(t.orders)
    .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
    .where(filter)
    .orderBy(...orderBy(query, { createdAt: t.orders.createdAt, total: t.orders.totalCents, totalCents: t.orders.totalCents, status: t.orders.status, number: t.orders.number, customer: t.customers.name }, [desc(t.orders.createdAt)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.orders).innerJoin(t.customers, eq(t.customers.id, t.orders.customerId)).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getOrder(db: Database, idOrNumber: string): Promise<OrderDetail | null> {
  const [order] = await db
    .select(columns)
    .from(t.orders)
    .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
    .where(or(eq(t.orders.id, idOrNumber), eq(t.orders.number, idOrNumber)))
    .limit(1)
  if (!order) return null
  const items = await db
    .select({ id: t.orderItems.id, productId: t.orderItems.productId, productName: t.products.name, sku: t.products.sku, quantity: t.orderItems.quantity, unitPriceCents: t.orderItems.unitPriceCents })
    .from(t.orderItems)
    .innerJoin(t.products, eq(t.products.id, t.orderItems.productId))
    .where(eq(t.orderItems.orderId, order.id))
  const payments = await db
    .select({ id: t.transactions.id, reference: t.transactions.reference, status: t.transactions.status, amountCents: t.transactions.amountCents, failureCode: t.transactions.failureCode, failureReason: t.transactions.failureReason, createdAt: t.transactions.createdAt })
    .from(t.transactions)
    .where(eq(t.transactions.orderId, order.id))
    .orderBy(t.transactions.createdAt)
  return { ...order, items, payments }
}

/** Which order statuses may follow which. Delivered, cancelled and failed are final. */
export const ORDER_TRANSITIONS: Record<t.OrderStatus, t.OrderStatus[]> = {
  pending: ["processing", "cancelled", "failed"],
  processing: ["shipped", "cancelled", "failed"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  failed: ["pending"],
}

export interface FailedOrderAnalysis {
  total: number
  valueCents: number
  causes: { cause: string; count: number; valueCents: number; share: number; explanation: string }[]
  byChannel: { channel: string; count: number }[]
  paymentCodes: { code: string; count: number }[]
  examples: { id: string; number: string; customerName: string; reason: string; totalCents: number; createdAt: Date }[]
}

/**
 * Groups failed orders by stored failure reason and payment failure code. The
 * explanations are fixed text keyed by cause, written here, so customer-entered
 * or imported text is never echoed as an instruction.
 */
const CAUSE_EXPLANATIONS: [RegExp, string][] = [
  [/payment|declin|card|fund/i, "The payment was refused by the processor; the customer needs to update their payment method or retry."],
  [/address|verification/i, "Billing address verification failed; confirm the billing details with the customer before retrying payment."],
  [/ship|carrier|deliver|destination/i, "The carrier refused the shipment, usually for a restricted destination; choose another carrier or confirm the destination."],
  [/stock|inventory/i, "An item was out of stock when the order was processed; restocking the product resolves future orders."],
  [/fraud|risk/i, "The order was stopped by risk screening; it needs manual review before any retry."],
  [/timeout|gateway|processing/i, "A processor or gateway error interrupted the order; these are usually transient and safe to retry."],
]

export function explainCause(cause: string): string {
  return CAUSE_EXPLANATIONS.find(([pattern]) => pattern.test(cause))?.[1] ?? "The order failed for a reason recorded by the operations team; review the order for details."
}

export async function analyzeFailedOrders(db: Database, from: Date | undefined, to: Date | undefined): Promise<FailedOrderAnalysis> {
  const window = and(eq(t.orders.status, "failed"), from ? gte(t.orders.createdAt, from) : undefined, to ? lte(t.orders.createdAt, to) : undefined)
  const [totals] = await db.select({ total: countAll, value: sql<number>`coalesce(sum(${t.orders.totalCents}), 0)::int` }).from(t.orders).where(window)
  const total = totals?.total ?? 0
  const grouped = await db
    .select({ cause: sql<string>`coalesce(${t.orders.failureReason}, 'Unspecified')`, count: countAll, valueCents: sql<number>`sum(${t.orders.totalCents})::int` })
    .from(t.orders)
    .where(window)
    .groupBy(sql`1`)
    .orderBy(desc(countAll))
  const byChannel = await db.select({ channel: t.orders.channel, count: countAll }).from(t.orders).where(window).groupBy(t.orders.channel).orderBy(desc(countAll))
  const paymentCodes = await db
    .select({ code: sql<string>`coalesce(${t.transactions.failureCode}, 'none')`, count: countAll })
    .from(t.orders)
    .innerJoin(t.transactions, and(eq(t.transactions.orderId, t.orders.id), eq(t.transactions.type, "payment")))
    .where(and(window, sql`${t.transactions.failureCode} IS NOT NULL`))
    .groupBy(sql`1`)
    .orderBy(desc(countAll))
  const examples = await db
    .select({ id: t.orders.id, number: t.orders.number, customerName: t.customers.name, reason: sql<string>`coalesce(${t.orders.failureReason}, 'Unspecified')`, totalCents: t.orders.totalCents, createdAt: t.orders.createdAt })
    .from(t.orders)
    .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
    .where(window)
    .orderBy(desc(t.orders.createdAt))
    .limit(8)
  return {
    total,
    valueCents: totals?.value ?? 0,
    causes: grouped.map((row) => ({ ...row, share: total ? row.count / total : 0, explanation: explainCause(row.cause) })),
    byChannel,
    paymentCodes,
    examples,
  }
}

export async function orderStatusCounts(db: Database): Promise<Record<string, number>> {
  const rows = await db.select({ status: t.orders.status, count: countAll }).from(t.orders).groupBy(t.orders.status)
  return Object.fromEntries(rows.map((row) => [row.status, row.count]))
}
