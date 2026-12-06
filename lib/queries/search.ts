import { desc, eq, ilike, or } from "drizzle-orm"

import type { Permission } from "@/lib/auth/permissions"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { likeTerm } from "./common"

export interface SearchHit {
  kind: "customer" | "order" | "transaction" | "ticket" | "product"
  id: string
  title: string
  subtitle: string
  href: string
  group: string
}

/** Global search for ⌘K, limited to the modules the user may read. */
export async function globalSearch(db: Database, text: string, permissions: ReadonlySet<Permission>): Promise<SearchHit[]> {
  const term = likeTerm(text)
  const hits: SearchHit[] = []
  if (permissions.has("customers:read")) {
    const rows = await db.select({ id: t.customers.id, name: t.customers.name, company: t.customers.company, email: t.customers.email }).from(t.customers).where(or(ilike(t.customers.name, term), ilike(t.customers.company, term), ilike(t.customers.email, term))).limit(5)
    hits.push(...rows.map((row) => ({ kind: "customer" as const, id: row.id, title: row.name, subtitle: `${row.company} · ${row.email}`, href: `/customers?q=${encodeURIComponent(row.name)}&open=${row.id}`, group: "Customers" })))
  }
  if (permissions.has("orders:read")) {
    const rows = await db.select({ id: t.orders.id, number: t.orders.number, status: t.orders.status, customer: t.customers.name }).from(t.orders).innerJoin(t.customers, eq(t.customers.id, t.orders.customerId)).where(ilike(t.orders.number, term)).orderBy(desc(t.orders.createdAt)).limit(5)
    hits.push(...rows.map((row) => ({ kind: "order" as const, id: row.id, title: row.number, subtitle: `${row.customer} · ${row.status}`, href: `/orders?q=${encodeURIComponent(row.number)}&open=${row.id}`, group: "Orders" })))
  }
  if (permissions.has("transactions:read")) {
    const rows = await db.select({ id: t.transactions.id, reference: t.transactions.reference, status: t.transactions.status }).from(t.transactions).where(ilike(t.transactions.reference, term)).limit(5)
    hits.push(...rows.map((row) => ({ kind: "transaction" as const, id: row.id, title: row.reference, subtitle: row.status, href: `/transactions?q=${encodeURIComponent(row.reference)}&open=${row.id}`, group: "Transactions" })))
  }
  if (permissions.has("tickets:read")) {
    const rows = await db.select({ id: t.supportTickets.id, number: t.supportTickets.number, subject: t.supportTickets.subject }).from(t.supportTickets).where(or(ilike(t.supportTickets.number, term), ilike(t.supportTickets.subject, term))).limit(5)
    hits.push(...rows.map((row) => ({ kind: "ticket" as const, id: row.id, title: `${row.number} · ${row.subject}`, subtitle: "Support ticket", href: `/tickets?q=${encodeURIComponent(row.number)}&open=${row.id}`, group: "Support tickets" })))
  }
  if (permissions.has("inventory:read")) {
    const rows = await db.select({ id: t.products.id, name: t.products.name, sku: t.products.sku }).from(t.products).where(or(ilike(t.products.name, term), ilike(t.products.sku, term))).limit(5)
    hits.push(...rows.map((row) => ({ kind: "product" as const, id: row.id, title: row.name, subtitle: row.sku, href: `/inventory?q=${encodeURIComponent(row.sku)}&open=${row.id}`, group: "Products" })))
  }
  return hits
}
