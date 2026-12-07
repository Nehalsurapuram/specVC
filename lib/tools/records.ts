import { and, asc, ilike, inArray, or } from "drizzle-orm"
import { z } from "zod"

import type { Permission } from "@/lib/auth/permissions"
import * as t from "@/lib/db/schema"
import { DEFAULT_RETRY } from "@/lib/workflow/errors"

import { plural, RecordId } from "./shared"
import { defineTool } from "./types"

/**
 * Read tools the engine uses itself: re-reading records after a write
 * (postconditions) and resolving names to records before planning.
 */

const READ_RESOURCES = ["orders", "tickets", "tasks", "reports"] as const
const READ_PERMISSION: Record<(typeof READ_RESOURCES)[number], Permission> = {
  orders: "orders:read",
  tickets: "tickets:read",
  tasks: "tasks:read",
  reports: "reports:read",
}

const RecordState = z.object({ id: z.string(), label: z.string(), status: z.string(), revenueCents: z.number().nullable() })

export const readRecords = defineTool({
  name: "readRecords",
  title: "Re-read records",
  description: "Reads the current state (status, totals) of specific orders, tickets, tasks or reports by id. Used to verify a change after it was made.",
  module: "dashboard",
  inputSchema: z.object({ resource: z.enum(READ_RESOURCES), ids: z.array(RecordId).min(1).max(200) }),
  outputSchema: z.object({ records: z.array(RecordState) }),
  permissions: [],
  inputPermissions: (input) => [READ_PERMISSION[input.resource]],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 5_000,
  expectedResult: (input) => `The current state of ${plural(input.ids.length, "record")}`,
  async execute(input, ctx) {
    let records: z.infer<typeof RecordState>[]
    switch (input.resource) {
      case "orders":
        records = (await ctx.db.select({ id: t.orders.id, label: t.orders.number, status: t.orders.status }).from(t.orders).where(inArray(t.orders.id, input.ids))).map((row) => ({ ...row, revenueCents: null }))
        break
      case "tickets":
        records = (await ctx.db.select({ id: t.supportTickets.id, label: t.supportTickets.number, status: t.supportTickets.status }).from(t.supportTickets).where(inArray(t.supportTickets.id, input.ids))).map((row) => ({ ...row, revenueCents: null }))
        break
      case "tasks":
        records = (await ctx.db.select({ id: t.tasks.id, label: t.tasks.title, status: t.tasks.status }).from(t.tasks).where(inArray(t.tasks.id, input.ids))).map((row) => ({ ...row, revenueCents: null }))
        break
      case "reports":
        records = (await ctx.db.select({ id: t.reports.id, label: t.reports.title, data: t.reports.data }).from(t.reports).where(inArray(t.reports.id, input.ids))).map((row) => ({
          id: row.id,
          label: row.label,
          status: "saved",
          revenueCents: (row.data as { revenueCents?: number } | null)?.revenueCents ?? null,
        }))
        break
    }
    return { output: { records }, effects: { summary: `Re-read ${plural(records.length, "record")}.` } }
  },
})

const OPEN_ORDER_STATUSES = ["pending", "processing"] as const

export const lookupCustomers = defineTool({
  name: "lookupCustomers",
  title: "Look up customers",
  description: "Finds customers by name (first name, full name or company) with their open (pending or processing) orders. Used to resolve a name to exactly one record before anything changes.",
  module: "customers",
  inputSchema: z.object({ name: z.string().trim().min(2).max(60) }),
  outputSchema: z.object({
    matches: z.array(
      z.object({
        customerId: z.string(),
        name: z.string(),
        company: z.string(),
        openOrders: z.array(z.object({ id: z.string(), number: z.string(), status: z.string(), totalCents: z.number(), createdAt: z.string() })),
      })
    ),
  }),
  permissions: ["customers:read", "orders:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 5_000,
  expectedResult: (input) => `Customers named "${input.name}" and their open orders`,
  async execute(input, ctx) {
    // Parameterized ILIKE on a cleaned name; wildcards typed by the user are stripped first.
    const name = input.name.replace(/[%_\\]/g, "")
    const customers = await ctx.db
      .select({ id: t.customers.id, name: t.customers.name, company: t.customers.company })
      .from(t.customers)
      .where(or(ilike(t.customers.name, `${name}`), ilike(t.customers.name, `${name} %`), ilike(t.customers.company, `${name}%`)))
      .orderBy(asc(t.customers.name))
      .limit(20)
    const orders = customers.length
      ? await ctx.db
          .select({ id: t.orders.id, number: t.orders.number, status: t.orders.status, totalCents: t.orders.totalCents, createdAt: t.orders.createdAt, customerId: t.orders.customerId })
          .from(t.orders)
          .where(and(inArray(t.orders.customerId, customers.map((customer) => customer.id)), inArray(t.orders.status, [...OPEN_ORDER_STATUSES])))
          .orderBy(asc(t.orders.createdAt))
      : []
    const matches = customers.map((customer) => ({
      customerId: customer.id,
      name: customer.name,
      company: customer.company,
      openOrders: orders.filter((order) => order.customerId === customer.id).map((order) => ({ id: order.id, number: order.number, status: order.status, totalCents: order.totalCents, createdAt: order.createdAt.toISOString() })),
    }))
    return { output: { matches }, effects: { summary: `${plural(matches.length, "customer")} match "${input.name}".` } }
  },
})
