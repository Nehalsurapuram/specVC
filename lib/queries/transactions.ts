import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, dateBound, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

export const TRANSACTION_FILTERS = ["status", "method", "type", "from", "to", "customer"] as const

const columns = {
  id: t.transactions.id,
  reference: t.transactions.reference,
  orderId: t.transactions.orderId,
  orderNumber: t.orders.number,
  customerId: t.transactions.customerId,
  customerName: t.customers.name,
  type: t.transactions.type,
  status: t.transactions.status,
  method: t.transactions.method,
  amountCents: t.transactions.amountCents,
  currency: t.transactions.currency,
  processor: t.transactions.processor,
  failureCode: t.transactions.failureCode,
  failureReason: t.transactions.failureReason,
  createdAt: t.transactions.createdAt,
}

export type TransactionRecord = {
  id: string
  reference: string
  orderId: string | null
  orderNumber: string | null
  customerId: string
  customerName: string
  type: string
  status: string
  method: string
  amountCents: number
  currency: string
  processor: string
  failureCode: string | null
  failureReason: string | null
  createdAt: Date
}

function where(query: ParsedListQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  const status = allowed(filterValues(query, "status"), t.TRANSACTION_STATUSES)
  const method = allowed(filterValues(query, "method"), t.PAYMENT_METHODS)
  const type = allowed(filterValues(query, "type"), t.TRANSACTION_TYPES)
  if (status.length) conditions.push(inArray(t.transactions.status, status))
  if (method.length) conditions.push(inArray(t.transactions.method, method))
  if (type.length) conditions.push(inArray(t.transactions.type, type))
  const ids = filterValues(query, "ids")
  if (ids.length) conditions.push(inArray(t.transactions.id, ids.slice(0, 200)))
  const customer = filterValues(query, "customer")[0]
  if (customer) conditions.push(eq(t.transactions.customerId, customer))
  const from = dateBound(query, "from")
  const to = dateBound(query, "to")
  if (from) conditions.push(gte(t.transactions.createdAt, from))
  if (to) conditions.push(lte(t.transactions.createdAt, to))
  if (query.search?.trim()) {
    const term = likeTerm(query.search)
    conditions.push(or(ilike(t.transactions.reference, term), ilike(t.customers.name, term), ilike(t.transactions.failureCode, term), ilike(t.orders.number, term)))
  }
  return and(...conditions)
}

export async function listTransactions(db: Database, query: ParsedListQuery): Promise<ListResult<TransactionRecord>> {
  const filter = where(query)
  const base = db.select(columns).from(t.transactions).innerJoin(t.customers, eq(t.customers.id, t.transactions.customerId)).leftJoin(t.orders, eq(t.orders.id, t.transactions.orderId))
  const rows = await base
    .where(filter)
    .orderBy(...orderBy(query, { createdAt: t.transactions.createdAt, amount: t.transactions.amountCents, amountCents: t.transactions.amountCents, status: t.transactions.status, customer: t.customers.name }, [desc(t.transactions.createdAt)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.transactions).innerJoin(t.customers, eq(t.customers.id, t.transactions.customerId)).leftJoin(t.orders, eq(t.orders.id, t.transactions.orderId)).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getTransaction(db: Database, id: string): Promise<TransactionRecord | null> {
  const [row] = await db.select(columns).from(t.transactions).innerJoin(t.customers, eq(t.customers.id, t.transactions.customerId)).leftJoin(t.orders, eq(t.orders.id, t.transactions.orderId)).where(eq(t.transactions.id, id)).limit(1)
  return row ?? null
}

export interface FailureBreakdown {
  total: number
  amountCents: number
  byCode: { code: string; reason: string; count: number; amountCents: number }[]
  byProcessor: { processor: string; count: number }[]
  byMethod: { method: string; count: number }[]
  byDay: { day: string; count: number }[]
  /** Customers with more than one failure in the window. */
  repeatCustomers: { customerId: string; customerName: string; count: number }[]
}

/** Aggregates failed payments in a window. Pure SQL over stored records; nothing is sent to a model. */
export async function failedTransactionBreakdown(db: Database, from: Date, to: Date): Promise<FailureBreakdown> {
  const window = and(eq(t.transactions.status, "failed"), gte(t.transactions.createdAt, from), lte(t.transactions.createdAt, to))
  const [totals] = await db.select({ total: countAll, amount: sql<number>`coalesce(sum(${t.transactions.amountCents}), 0)::int` }).from(t.transactions).where(window)
  const byCode = await db
    .select({ code: sql<string>`coalesce(${t.transactions.failureCode}, 'unknown')`, reason: sql<string>`coalesce(max(${t.transactions.failureReason}), 'Unknown')`, count: countAll, amountCents: sql<number>`sum(${t.transactions.amountCents})::int` })
    .from(t.transactions)
    .where(window)
    .groupBy(sql`1`)
    .orderBy(desc(countAll))
  const byProcessor = await db.select({ processor: t.transactions.processor, count: countAll }).from(t.transactions).where(window).groupBy(t.transactions.processor).orderBy(desc(countAll))
  const byMethod = await db.select({ method: t.transactions.method, count: countAll }).from(t.transactions).where(window).groupBy(t.transactions.method).orderBy(desc(countAll))
  const byDay = await db
    .select({ day: sql<string>`to_char(date_trunc('day', ${t.transactions.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`, count: countAll })
    .from(t.transactions)
    .where(window)
    .groupBy(sql`1`)
    .orderBy(sql`1`)
  const repeatCustomers = await db
    .select({ customerId: t.transactions.customerId, customerName: t.customers.name, count: countAll })
    .from(t.transactions)
    .innerJoin(t.customers, eq(t.customers.id, t.transactions.customerId))
    .where(window)
    .groupBy(t.transactions.customerId, t.customers.name)
    .having(sql`count(*) > 1`)
    .orderBy(desc(countAll))
    .limit(10)
  return { total: totals?.total ?? 0, amountCents: totals?.amount ?? 0, byCode, byProcessor, byMethod, byDay, repeatCustomers }
}
