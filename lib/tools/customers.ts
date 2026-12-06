import { and, eq } from "drizzle-orm"
import { z } from "zod"

import * as t from "@/lib/db/schema"
import { ListQuerySchema } from "@/lib/queries/common"
import { listCustomers } from "@/lib/queries/customers"
import { getTicket, listTickets, TICKET_TRANSITIONS } from "@/lib/queries/tickets"
import { DEFAULT_RETRY, NO_RETRY, WorkflowError } from "@/lib/workflow/errors"

import { Limit, money, plural, PREVIEW_ROWS, RecordId, RecordRef } from "./shared"
import { defineTool } from "./types"

const CustomerSummary = z.object({ id: z.string(), name: z.string(), company: z.string(), segment: z.string(), status: z.string(), openTickets: z.number(), orderCount: z.number(), lifetimeValueCents: z.number() })

export const getCustomerDetails = defineTool({
  name: "getCustomerDetails",
  title: "Get customer details",
  description: "Loads customer records (contact, segment, open tickets, orders, lifetime value) by id, or customers with unresolved tickets.",
  module: "customers",
  inputSchema: z.object({ customerIds: z.array(RecordId).max(200).default([]), unresolvedTicketsOnly: z.boolean().default(false), limit: Limit(100, 200) }),
  outputSchema: z.object({ total: z.number(), customers: z.array(CustomerSummary), ids: z.array(z.string()), openTickets: z.number() }),
  permissions: ["customers:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 8_000,
  expectedResult: (input) => (input.customerIds.length ? `Details for ${plural(input.customerIds.length, "customer")}` : "Customer details"),
  async execute(input, ctx) {
    const query = ListQuerySchema.parse({ pageSize: input.limit, filters: { ids: input.customerIds, tickets: input.unresolvedTicketsOnly ? "unresolved" : undefined } })
    const result = await listCustomers(ctx.db, query)
    const customers = result.rows.map(({ id, name, company, segment, status, openTickets, orderCount, lifetimeValueCents }) => ({ id, name, company, segment, status, openTickets, orderCount, lifetimeValueCents }))
    const openTickets = customers.reduce((sum, customer) => sum + customer.openTickets, 0)
    return {
      output: { total: result.total, customers: customers.slice(0, PREVIEW_ROWS * 2), ids: customers.map((customer) => customer.id), openTickets },
      effects: { summary: `Loaded ${plural(result.total, "customer")} with ${plural(openTickets, "open ticket")} and ${money(customers.reduce((sum, customer) => sum + customer.lifetimeValueCents, 0))} lifetime value.` },
    }
  },
  async verify(input, output) {
    const ok = !input.unresolvedTicketsOnly || output.customers.every((customer) => customer.openTickets > 0)
    return { ok, expected: "customers match the request", actual: ok ? "all match" : "a customer without open tickets", message: ok ? "Every customer matches." : "A customer without unresolved tickets was returned." }
  },
})

const TicketSummary = z.object({ id: z.string(), number: z.string(), customerId: z.string(), customerName: z.string(), subject: z.string(), status: z.string(), priority: z.string(), createdAt: z.string() })

export const searchSupportTickets = defineTool({
  name: "searchSupportTickets",
  title: "Search support tickets",
  description: 'Finds support tickets by status ("unresolved" means open, in progress or waiting), priority, customer and text.',
  module: "tickets",
  inputSchema: z.object({
    status: z.array(z.enum([...t.TICKET_STATUSES, "unresolved"])).max(5).default([]),
    priority: z.array(z.enum(t.TICKET_PRIORITIES)).max(4).default([]),
    customerId: RecordId.nullable().default(null),
    search: z.string().max(80).nullable().default(null),
    limit: Limit(200),
  }),
  outputSchema: z.object({ total: z.number(), rows: z.array(TicketSummary), ids: z.array(z.string()), customerIds: z.array(z.string()), byPriority: z.record(z.string(), z.number()) }),
  permissions: ["tickets:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 8_000,
  expectedResult: (input) => `Support tickets${input.status.length ? ` with status ${input.status.join(" or ")}` : ""}`,
  async execute(input, ctx) {
    const query = ListQuerySchema.parse({ pageSize: input.limit, search: input.search ?? undefined, filters: { status: input.status, priority: input.priority, customer: input.customerId ?? undefined } })
    const result = await listTickets(ctx.db, query)
    // Ticket text is customer-supplied: it is returned as data for display and never interpreted.
    const rows = result.rows.map((row) => ({ id: row.id, number: row.number, customerId: row.customerId, customerName: row.customerName, subject: row.subject, status: row.status, priority: row.priority, createdAt: row.createdAt.toISOString() }))
    const byPriority: Record<string, number> = {}
    for (const row of rows) byPriority[row.priority] = (byPriority[row.priority] ?? 0) + 1
    const customerIds = [...new Set(rows.map((row) => row.customerId))]
    return {
      output: { total: result.total, rows: rows.slice(0, PREVIEW_ROWS), ids: rows.map((row) => row.id), customerIds, byPriority },
      effects: { summary: `Found ${plural(result.total, "ticket")} from ${plural(customerIds.length, "customer")}${byPriority.urgent ? `, ${byPriority.urgent} urgent` : ""}.` },
    }
  },
  async verify(input, output) {
    const statuses = input.status.flatMap((status) => (status === "unresolved" ? ["open", "in_progress", "waiting"] : [status]))
    const ok = output.rows.every((row) => statuses.length === 0 || statuses.includes(row.status))
    return { ok, expected: "rows match the status filter", actual: ok ? "all match" : "mismatch", message: ok ? "Every ticket matches the filter." : "A ticket outside the filter was returned." }
  },
})

export const updateTicketStatus = defineTool({
  name: "updateTicketStatus",
  title: "Update ticket status",
  description: "Moves one support ticket to a new status. Closing a ticket is final and needs confirmation.",
  module: "tickets",
  inputSchema: z.object({ ticket: RecordRef, status: z.enum(t.TICKET_STATUSES) }),
  outputSchema: z.object({ ticketId: z.string(), number: z.string(), previousStatus: z.string(), status: z.string() }),
  permissions: ["tickets:update"],
  risk: "medium",
  kind: "write",
  requiresConfirmation: (input) => input.status === "closed",
  async confirmationSummary(input, ctx) {
    const ticket = await getTicket(ctx.db, input.ticket)
    return { summary: ticket ? `Change ticket ${ticket.number} ("${ticket.subject.slice(0, 60)}") from ${ticket.status} to ${input.status}.` : `Change ticket ${input.ticket} to ${input.status}.` }
  },
  retry: { ...NO_RETRY, maxAttempts: 2, baseDelayMs: 300, maxDelayMs: 1000 },
  timeoutMs: 6_000,
  expectedResult: (input) => `Ticket ${input.ticket} has status ${input.status}`,
  async preconditions(input, ctx) {
    const ticket = await getTicket(ctx.db, input.ticket)
    if (!ticket) return { ok: false, kind: "not_found", reason: `Ticket ${input.ticket} does not exist.` }
    if (ticket.status === input.status) return { ok: true }
    const allowed = TICKET_TRANSITIONS[ticket.status as t.TicketStatus] ?? []
    if (!allowed.includes(input.status)) return { ok: false, kind: "precondition_failed", reason: `Ticket ${ticket.number} is ${ticket.status}; it cannot move to ${input.status}.` }
    return { ok: true }
  },
  async execute(input, ctx) {
    const ticket = await getTicket(ctx.db, input.ticket)
    if (!ticket) throw new WorkflowError("not_found", `Ticket ${input.ticket} does not exist.`)
    if (ticket.status !== input.status) {
      const resolved = input.status === "resolved" || input.status === "closed"
      const updated = await ctx.db
        .update(t.supportTickets)
        .set({ status: input.status, updatedAt: ctx.now, resolvedAt: resolved ? (ticket.resolvedAt ?? ctx.now) : null })
        .where(and(eq(t.supportTickets.id, ticket.id), eq(t.supportTickets.status, ticket.status)))
        .returning({ id: t.supportTickets.id })
      if (updated.length === 0) throw new WorkflowError("conflict", `Ticket ${ticket.number} changed while the workflow ran.`)
    }
    return {
      output: { ticketId: ticket.id, number: ticket.number, previousStatus: ticket.status, status: input.status },
      effects: {
        summary: ticket.status === input.status ? `Ticket ${ticket.number} was already ${input.status}.` : `Ticket ${ticket.number}: ${ticket.status} → ${input.status}.`,
        previousState: { status: ticket.status },
        newState: { status: input.status },
        actions: [{ type: "refresh", resources: ["tickets", "customers", "metrics"] }],
      },
    }
  },
  async verify(_input, output, ctx) {
    const [row] = await ctx.db.select({ status: t.supportTickets.status }).from(t.supportTickets).where(eq(t.supportTickets.id, output.ticketId)).limit(1)
    const ok = row?.status === output.status
    return { ok, expected: output.status, actual: row?.status ?? "missing", message: ok ? `Re-read ticket ${output.number}: status is ${output.status}.` : `Ticket ${output.number} reads ${row?.status ?? "missing"}.` }
  },
  async compensate(_input, output, ctx) {
    if (output.previousStatus === output.status) return { summary: `Ticket ${output.number} was not changed.` }
    await ctx.db.update(t.supportTickets).set({ status: output.previousStatus, updatedAt: ctx.now }).where(and(eq(t.supportTickets.id, output.ticketId), eq(t.supportTickets.status, output.status)))
    return { summary: `Restored ticket ${output.number} to ${output.previousStatus}.` }
  },
})
