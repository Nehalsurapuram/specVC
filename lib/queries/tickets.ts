import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, dateBound, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

export const TICKET_FILTERS = ["status", "priority", "customer", "from", "to"] as const

const assignee = alias(t.users, "assignee")

const PRIORITY_RANK = sql<number>`case ${t.supportTickets.priority} when 'urgent' then 4 when 'high' then 3 when 'medium' then 2 else 1 end`

const columns = {
  id: t.supportTickets.id,
  number: t.supportTickets.number,
  customerId: t.supportTickets.customerId,
  customerName: t.customers.name,
  customerCompany: t.customers.company,
  orderId: t.supportTickets.orderId,
  assigneeId: t.supportTickets.assigneeId,
  assigneeName: assignee.name,
  subject: t.supportTickets.subject,
  description: t.supportTickets.description,
  category: t.supportTickets.category,
  status: t.supportTickets.status,
  priority: t.supportTickets.priority,
  createdAt: t.supportTickets.createdAt,
  updatedAt: t.supportTickets.updatedAt,
  resolvedAt: t.supportTickets.resolvedAt,
}

export type TicketRecord = {
  id: string
  number: string
  customerId: string
  customerName: string
  customerCompany: string
  orderId: string | null
  assigneeId: string | null
  assigneeName: string | null
  subject: string
  description: string
  category: string
  status: string
  priority: string
  createdAt: Date
  updatedAt: Date
  resolvedAt: Date | null
}

/** Status changes a ticket may make. Closed is final. */
export const TICKET_TRANSITIONS: Record<t.TicketStatus, t.TicketStatus[]> = {
  open: ["in_progress", "waiting", "resolved", "closed"],
  in_progress: ["waiting", "resolved", "open"],
  waiting: ["in_progress", "resolved", "open"],
  resolved: ["closed", "open"],
  closed: [],
}

function where(query: ParsedListQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  const statusFilter = filterValues(query, "status")
  const status = statusFilter.includes("unresolved") ? ["open", "in_progress", "waiting"] : allowed(statusFilter, t.TICKET_STATUSES)
  const priority = allowed(filterValues(query, "priority"), t.TICKET_PRIORITIES)
  if (status.length) conditions.push(inArray(t.supportTickets.status, status))
  if (priority.length) conditions.push(inArray(t.supportTickets.priority, priority))
  const ids = filterValues(query, "ids")
  if (ids.length) conditions.push(inArray(t.supportTickets.id, ids.slice(0, 200)))
  const customer = filterValues(query, "customer")[0]
  if (customer) conditions.push(eq(t.supportTickets.customerId, customer))
  const from = dateBound(query, "from")
  const to = dateBound(query, "to")
  if (from) conditions.push(gte(t.supportTickets.createdAt, from))
  if (to) conditions.push(lte(t.supportTickets.createdAt, to))
  if (query.search?.trim()) {
    const term = likeTerm(query.search)
    conditions.push(or(ilike(t.supportTickets.number, term), ilike(t.supportTickets.subject, term), ilike(t.customers.name, term), ilike(t.customers.company, term)))
  }
  return and(...conditions)
}

function base(db: Database) {
  return db.select(columns).from(t.supportTickets).innerJoin(t.customers, eq(t.customers.id, t.supportTickets.customerId)).leftJoin(assignee, eq(assignee.id, t.supportTickets.assigneeId))
}

export async function listTickets(db: Database, query: ParsedListQuery): Promise<ListResult<TicketRecord>> {
  const filter = where(query)
  const rows = await base(db)
    .where(filter)
    .orderBy(...orderBy(query, { createdAt: t.supportTickets.createdAt, updatedAt: t.supportTickets.updatedAt, priority: PRIORITY_RANK, number: t.supportTickets.number, customer: t.customers.name }, [desc(PRIORITY_RANK), desc(t.supportTickets.createdAt)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.supportTickets).innerJoin(t.customers, eq(t.customers.id, t.supportTickets.customerId)).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getTicket(db: Database, idOrNumber: string): Promise<TicketRecord | null> {
  const [row] = await base(db)
    .where(or(eq(t.supportTickets.id, idOrNumber), eq(t.supportTickets.number, idOrNumber)))
    .limit(1)
  return row ?? null
}
