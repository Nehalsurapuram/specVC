import { and, eq } from "drizzle-orm"
import { z } from "zod"

import { resolveDateRange } from "@/lib/intent/dates"
import * as t from "@/lib/db/schema"
import { ListQuerySchema } from "@/lib/queries/common"
import { analyzeFailedOrders as analyzeFailedOrdersQuery, getOrder, listOrders, ORDER_TRANSITIONS } from "@/lib/queries/orders"
import { DEFAULT_RETRY, NO_RETRY, WorkflowError } from "@/lib/workflow/errors"

import { Limit, money, OptionalDateRange, plural, PREVIEW_ROWS, RecordId, RecordRef } from "./shared"
import { defineTool } from "./types"

const OrderFilters = z.object({
  status: z.array(z.enum(t.ORDER_STATUSES)).max(6).default([]),
  channel: z.array(z.enum(t.ORDER_CHANNELS)).max(4).default([]),
  dateRange: OptionalDateRange,
  customerId: RecordId.nullable().default(null),
  search: z.string().max(80).nullable().default(null),
})

export function orderPageParams(input: z.infer<typeof OrderFilters>, now: Date): Record<string, string> {
  const range = input.dateRange ? resolveDateRange(input.dateRange, now) : null
  const params: Record<string, string> = {}
  if (input.status.length) params.status = input.status.join(",")
  if (input.channel.length) params.channel = input.channel.join(",")
  if (input.customerId) params.customer = input.customerId
  if (input.search) params.q = input.search
  if (range) {
    params.from = range.fromDay
    params.to = range.toDay
  }
  return params
}

const OrderSummary = z.object({ id: z.string(), number: z.string(), customerId: z.string(), customerName: z.string(), status: z.string(), channel: z.string(), totalCents: z.number(), failureReason: z.string().nullable(), createdAt: z.string() })

export const searchOrders = defineTool({
  name: "searchOrders",
  title: "Search orders",
  description: "Finds orders by status, channel, customer, date range and order number or customer name.",
  module: "orders",
  inputSchema: OrderFilters.extend({ limit: Limit(200) }),
  outputSchema: z.object({ total: z.number(), valueCents: z.number(), rows: z.array(OrderSummary), ids: z.array(z.string()), params: z.record(z.string(), z.string()) }),
  permissions: ["orders:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 8_000,
  expectedResult: (input) => `Orders${input.status.length ? ` with status ${input.status.join(" or ")}` : ""}`,
  async execute(input, ctx) {
    const params = orderPageParams(input, ctx.now)
    const query = ListQuerySchema.parse({ pageSize: input.limit, search: input.search ?? undefined, filters: { status: input.status, channel: input.channel, customer: input.customerId ?? undefined, from: params.from, to: params.to } })
    const result = await listOrders(ctx.db, query)
    const rows = result.rows.map((row) => ({ id: row.id, number: row.number, customerId: row.customerId, customerName: row.customerName, status: row.status, channel: row.channel, totalCents: row.totalCents, failureReason: row.failureReason, createdAt: row.createdAt.toISOString() }))
    const valueCents = rows.reduce((sum, row) => sum + row.totalCents, 0)
    return {
      output: { total: result.total, valueCents, rows: rows.slice(0, PREVIEW_ROWS), ids: rows.map((row) => row.id), params },
      effects: { summary: `Found ${plural(result.total, "order")} worth ${money(valueCents)}${result.total > rows.length ? ` (first ${rows.length} loaded)` : ""}.` },
    }
  },
  async verify(input, output) {
    const ok = output.rows.every((row) => input.status.length === 0 || input.status.includes(row.status as never))
    return { ok, expected: "rows match the status filter", actual: ok ? "all rows match" : "mismatch", message: ok ? "Every returned order matches the filter." : "An order outside the filter was returned." }
  },
})

export const analyzeFailedOrders = defineTool({
  name: "analyzeFailedOrders",
  title: "Investigate failed orders",
  description: "Groups failed orders by recorded cause and channel, links payment failure codes, and explains each cause from a fixed catalog.",
  module: "orders",
  inputSchema: z.object({ dateRange: OptionalDateRange }),
  outputSchema: z.object({
    total: z.number(),
    valueCents: z.number(),
    causes: z.array(z.object({ cause: z.string(), count: z.number(), valueCents: z.number(), share: z.number(), explanation: z.string() })),
    byChannel: z.array(z.object({ channel: z.string(), count: z.number() })),
    paymentCodes: z.array(z.object({ code: z.string(), count: z.number() })),
    examples: z.array(z.object({ id: z.string(), number: z.string(), customerName: z.string(), reason: z.string(), totalCents: z.number(), createdAt: z.string() })),
    range: z.object({ from: z.string(), to: z.string(), label: z.string() }).nullable(),
  }),
  permissions: ["orders:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: () => "Failed orders grouped by cause, each with an explanation",
  async execute(input, ctx) {
    const range = input.dateRange ? resolveDateRange(input.dateRange, ctx.now) : null
    const analysis = await analyzeFailedOrdersQuery(ctx.db, range?.from, range?.to)
    const top = analysis.causes[0]
    return {
      output: { ...analysis, examples: analysis.examples.map((example) => ({ ...example, createdAt: example.createdAt.toISOString() })), range: range ? { from: range.fromDay, to: range.toDay, label: range.label } : null },
      effects: { summary: `${plural(analysis.total, "failed order")} (${money(analysis.valueCents)})${top ? `; the leading cause is "${top.cause}" (${Math.round(top.share * 100)}%)` : ""}.` },
    }
  },
  async verify(_input, output) {
    const sum = output.causes.reduce((total, cause) => total + cause.count, 0)
    return { ok: sum === output.total, expected: output.total, actual: sum, message: sum === output.total ? "Every failed order is assigned a cause." : "Cause counts do not match the total." }
  },
})

const DESTRUCTIVE_ORDER_STATUSES = new Set<string>(["cancelled", "failed"])

export const updateOrderStatus = defineTool({
  name: "updateOrderStatus",
  title: "Update order status",
  description: "Moves one order to a new status, following the allowed transitions (pending → processing → shipped → delivered; pending or processing → cancelled or failed). Cancelling or failing an order needs confirmation.",
  module: "orders",
  inputSchema: z.object({ order: RecordRef, status: z.enum(t.ORDER_STATUSES), reason: z.string().max(200).nullable().default(null) }),
  outputSchema: z.object({ orderId: z.string(), number: z.string(), previousStatus: z.string(), status: z.string() }),
  permissions: ["orders:update"],
  risk: "medium",
  inputRisk: (input) => (DESTRUCTIVE_ORDER_STATUSES.has(input.status) ? "high" : "medium"),
  kind: "write",
  requiresConfirmation: (input) => DESTRUCTIVE_ORDER_STATUSES.has(input.status),
  async confirmationSummary(input, ctx) {
    const order = await getOrder(ctx.db, input.order)
    return {
      summary: order ? `Change order ${order.number} (${order.customerName}, ${money(order.totalCents)}) from ${order.status} to ${input.status}.` : `Change order ${input.order} to ${input.status}.`,
      details: order ? { order: order.number, customer: order.customerName, from: order.status, to: input.status, reason: input.reason } : undefined,
    }
  },
  retry: { ...NO_RETRY, maxAttempts: 2, baseDelayMs: 300, maxDelayMs: 1000 },
  timeoutMs: 6_000,
  expectedResult: (input) => `Order ${input.order} has status ${input.status}`,
  async preconditions(input, ctx) {
    const order = await getOrder(ctx.db, input.order)
    if (!order) return { ok: false, kind: "not_found", reason: `Order ${input.order} does not exist.` }
    if (order.status === input.status) return { ok: true }
    const allowed = ORDER_TRANSITIONS[order.status as t.OrderStatus] ?? []
    if (!allowed.includes(input.status)) return { ok: false, kind: "precondition_failed", reason: `Order ${order.number} is ${order.status}; it cannot move to ${input.status}. Allowed: ${allowed.join(", ") || "none (final status)"}.` }
    return { ok: true }
  },
  async execute(input, ctx) {
    const order = await getOrder(ctx.db, input.order)
    if (!order) throw new WorkflowError("not_found", `Order ${input.order} does not exist.`)
    if (order.status !== input.status) {
      // Conditional update: only applies if nobody changed the order since the precondition check.
      const updated = await ctx.db
        .update(t.orders)
        .set({ status: input.status, updatedAt: ctx.now, failureReason: input.status === "failed" ? (input.reason ?? "Marked failed by an operator") : order.failureReason })
        .where(and(eq(t.orders.id, order.id), eq(t.orders.status, order.status)))
        .returning({ id: t.orders.id })
      if (updated.length === 0) throw new WorkflowError("conflict", `Order ${order.number} changed while the workflow ran; re-plan to see its current status.`)
    }
    return {
      output: { orderId: order.id, number: order.number, previousStatus: order.status, status: input.status },
      effects: {
        summary: order.status === input.status ? `Order ${order.number} was already ${input.status}; nothing changed.` : `Order ${order.number}: ${order.status} → ${input.status}.`,
        previousState: { status: order.status },
        newState: { status: input.status },
        actions: [{ type: "refresh", resources: ["orders", "metrics"] }],
      },
    }
  },
  async verify(_input, output, ctx) {
    const [row] = await ctx.db.select({ status: t.orders.status }).from(t.orders).where(eq(t.orders.id, output.orderId)).limit(1)
    const ok = row?.status === output.status
    return { ok, expected: output.status, actual: row?.status ?? "missing", message: ok ? `Re-read order ${output.number}: status is ${output.status}.` : `Order ${output.number} reads ${row?.status ?? "missing"}, expected ${output.status}.` }
  },
  async compensate(_input, output, ctx) {
    if (output.previousStatus === output.status) return { summary: `Order ${output.number} was not changed.` }
    await ctx.db.update(t.orders).set({ status: output.previousStatus, updatedAt: ctx.now }).where(and(eq(t.orders.id, output.orderId), eq(t.orders.status, output.status)))
    return { summary: `Restored order ${output.number} to ${output.previousStatus}.`, restored: { status: output.previousStatus } }
  },
})
