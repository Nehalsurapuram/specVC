import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

export const CUSTOMER_FILTERS = ["segment", "status", "tickets"] as const
/** Tickets that still need work. */
export const UNRESOLVED_TICKET_STATUSES = ["open", "in_progress", "waiting"] as const

// Correlated subqueries name their tables explicitly. Drizzle prints columns without the table name in a
// single-table select list, so `${t.customers.id}` inside a subquery would bind to the inner table's id.
const openTickets = sql<number>`(select count(*)::int from "support_tickets" st where st."customer_id" = "customers"."id" and st."status" in ('open','in_progress','waiting'))`
const orderCount = sql<number>`(select count(*)::int from "orders" o where o."customer_id" = "customers"."id")`
const lifetimeValue = sql<number>`(select coalesce(sum(o."total_cents"), 0)::int from "orders" o where o."customer_id" = "customers"."id" and o."status" in ('processing','shipped','delivered'))`
const lastOrderAt = sql<Date | null>`(select max(o."created_at") from "orders" o where o."customer_id" = "customers"."id")`

const columns = {
  id: t.customers.id,
  name: t.customers.name,
  email: t.customers.email,
  company: t.customers.company,
  segment: t.customers.segment,
  status: t.customers.status,
  country: t.customers.country,
  city: t.customers.city,
  createdAt: t.customers.createdAt,
  openTickets,
  orderCount,
  lifetimeValueCents: lifetimeValue,
  lastOrderAt,
}

export type CustomerRecord = {
  id: string
  name: string
  email: string
  company: string
  segment: string
  status: string
  country: string
  city: string
  createdAt: Date
  openTickets: number
  orderCount: number
  lifetimeValueCents: number
  lastOrderAt: Date | null
}

function where(query: ParsedListQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  const segment = allowed(filterValues(query, "segment"), t.CUSTOMER_SEGMENTS)
  const status = allowed(filterValues(query, "status"), t.CUSTOMER_STATUSES)
  if (segment.length) conditions.push(inArray(t.customers.segment, segment))
  if (status.length) conditions.push(inArray(t.customers.status, status))
  if (filterValues(query, "tickets").includes("unresolved")) conditions.push(sql`${openTickets} > 0`)
  const ids = filterValues(query, "ids")
  if (ids.length) conditions.push(inArray(t.customers.id, ids.slice(0, 200)))
  if (query.search?.trim()) {
    const term = likeTerm(query.search)
    conditions.push(or(ilike(t.customers.name, term), ilike(t.customers.email, term), ilike(t.customers.company, term)))
  }
  return and(...conditions)
}

export async function listCustomers(db: Database, query: ParsedListQuery): Promise<ListResult<CustomerRecord>> {
  const filter = where(query)
  const rows = await db
    .select(columns)
    .from(t.customers)
    .where(filter)
    .orderBy(...orderBy(query, { name: t.customers.name, company: t.customers.company, createdAt: t.customers.createdAt, openTickets, lifetimeValue, orders: orderCount }, [desc(openTickets), t.customers.name]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.customers).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export type CustomerDetail = CustomerRecord & {
  recentOrders: { id: string; number: string; status: string; totalCents: number; createdAt: Date }[]
  tickets: { id: string; number: string; subject: string; status: string; priority: string; createdAt: Date }[]
  failedPayments: number
}

export async function getCustomer(db: Database, id: string): Promise<CustomerDetail | null> {
  const [customer] = await db.select(columns).from(t.customers).where(eq(t.customers.id, id)).limit(1)
  if (!customer) return null
  const recentOrders = await db
    .select({ id: t.orders.id, number: t.orders.number, status: t.orders.status, totalCents: t.orders.totalCents, createdAt: t.orders.createdAt })
    .from(t.orders)
    .where(eq(t.orders.customerId, id))
    .orderBy(desc(t.orders.createdAt))
    .limit(8)
  const tickets = await db
    .select({ id: t.supportTickets.id, number: t.supportTickets.number, subject: t.supportTickets.subject, status: t.supportTickets.status, priority: t.supportTickets.priority, createdAt: t.supportTickets.createdAt })
    .from(t.supportTickets)
    .where(eq(t.supportTickets.customerId, id))
    .orderBy(desc(t.supportTickets.createdAt))
    .limit(10)
  const [failed] = await db.select({ value: countAll }).from(t.transactions).where(and(eq(t.transactions.customerId, id), eq(t.transactions.status, "failed")))
  return { ...customer, recentOrders, tickets, failedPayments: failed?.value ?? 0 }
}
