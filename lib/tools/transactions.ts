import { z } from "zod"

import { resolveDateRange } from "@/lib/intent/dates"
import * as t from "@/lib/db/schema"
import { ListQuerySchema } from "@/lib/queries/common"
import { failedTransactionBreakdown, listTransactions } from "@/lib/queries/transactions"
import { DEFAULT_RETRY } from "@/lib/workflow/errors"

import { Limit, money, OptionalDateRange, plural, PREVIEW_ROWS, RecordId } from "./shared"
import { defineTool } from "./types"

const TransactionFilters = z.object({
  status: z.array(z.enum(t.TRANSACTION_STATUSES)).max(4).default([]),
  method: z.array(z.enum(t.PAYMENT_METHODS)).max(3).default([]),
  type: z.array(z.enum(t.TRANSACTION_TYPES)).max(2).default([]),
  dateRange: OptionalDateRange,
  customerId: RecordId.nullable().default(null),
  search: z.string().max(80).nullable().default(null),
})

const TransactionSummary = z.object({
  id: z.string(),
  reference: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  status: z.string(),
  method: z.string(),
  amountCents: z.number(),
  failureCode: z.string().nullable(),
  createdAt: z.string(),
})

function toListQuery(input: z.infer<typeof TransactionFilters>, now: Date, pageSize: number) {
  const range = input.dateRange ? resolveDateRange(input.dateRange, now) : null
  const query = ListQuerySchema.parse({
    pageSize,
    search: input.search ?? undefined,
    filters: {
      status: input.status,
      method: input.method,
      type: input.type,
      customer: input.customerId ?? undefined,
      from: range?.fromDay,
      to: range?.toDay,
    },
  })
  return { query, range }
}

/** URL parameters the Transactions page reads, so a workflow can put the same filter on screen. */
export function transactionPageParams(input: z.infer<typeof TransactionFilters>, now: Date): Record<string, string> {
  const range = input.dateRange ? resolveDateRange(input.dateRange, now) : null
  const params: Record<string, string> = {}
  if (input.status.length) params.status = input.status.join(",")
  if (input.method.length) params.method = input.method.join(",")
  if (input.type.length) params.type = input.type.join(",")
  if (input.customerId) params.customer = input.customerId
  if (input.search) params.q = input.search
  if (range) {
    params.from = range.fromDay
    params.to = range.toDay
  }
  return params
}

export const searchTransactions = defineTool({
  name: "searchTransactions",
  example: "Find all failed transactions from the last seven days.",
  title: "Search transactions",
  description: "Finds payment and refund transactions by status, method, type, customer, date range and text. Returns the matching count, a preview and all matching ids.",
  module: "transactions",
  inputSchema: TransactionFilters.extend({ limit: Limit(200) }),
  outputSchema: z.object({ total: z.number(), amountCents: z.number(), rows: z.array(TransactionSummary), ids: z.array(z.string()), customerIds: z.array(z.string()), range: z.object({ from: z.string(), to: z.string(), label: z.string() }).nullable() }),
  permissions: ["transactions:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 8_000,
  expectedResult: (input) => `Transactions${input.status.length ? ` with status ${input.status.join(" or ")}` : ""}${input.dateRange ? ` in ${resolveDateRange(input.dateRange, new Date()).label}` : ""}`,
  async execute(input, ctx) {
    const { query, range } = toListQuery(input, ctx.now, input.limit)
    const result = await listTransactions(ctx.db, query)
    const rows = result.rows.map((row) => ({ id: row.id, reference: row.reference, customerId: row.customerId, customerName: row.customerName, status: row.status, method: row.method, amountCents: row.amountCents, failureCode: row.failureCode, createdAt: row.createdAt.toISOString() }))
    const amountCents = rows.reduce((sum, row) => sum + row.amountCents, 0)
    return {
      output: {
        total: result.total,
        amountCents,
        rows: rows.slice(0, PREVIEW_ROWS),
        ids: rows.map((row) => row.id),
        customerIds: [...new Set(rows.map((row) => row.customerId))],
        range: range ? { from: range.fromDay, to: range.toDay, label: range.label } : null,
      },
      effects: { summary: `Found ${plural(result.total, "transaction")}${range ? ` in ${range.label}` : ""} worth ${money(amountCents)}${result.total > rows.length ? ` (first ${rows.length} loaded)` : ""}.` },
    }
  },
  async verify(input, output) {
    const ok = output.rows.every((row) => (input.status.length === 0 || input.status.includes(row.status as never)) && (!output.range || (row.createdAt.slice(0, 10) >= output.range.from && row.createdAt.slice(0, 10) <= output.range.to)))
    return { ok, expected: "every row matches the requested filters", actual: ok ? "all rows match" : "a row outside the filter was returned", message: ok ? `${output.rows.length} preview rows match the filters.` : "Returned rows do not match the requested filters." }
  },
})

export const filterTransactions = defineTool({
  name: "filterTransactions",
  title: "Filter the Transactions page",
  description: "Opens the Transactions page with the given filters applied, so the user sees the same records the workflow found.",
  module: "transactions",
  inputSchema: TransactionFilters,
  outputSchema: z.object({ params: z.record(z.string(), z.string()) }),
  permissions: ["transactions:read"],
  risk: "low",
  kind: "ui",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 2_000,
  expectedResult: () => "The Transactions page shows the filtered list",
  async execute(input, ctx) {
    const params = transactionPageParams(input, ctx.now)
    return {
      output: { params },
      effects: { summary: `Applied ${Object.keys(params).length} filter${Object.keys(params).length === 1 ? "" : "s"} on Transactions.`, actions: [{ type: "navigate", page: "transactions", params }] },
    }
  },
})

const BreakdownRow = z.object({ count: z.number() }).passthrough()

export const analyzeFailedTransactions = defineTool({
  name: "analyzeFailedTransactions",
  example: "Analyze why transactions failed in the last 30 days.",
  title: "Analyze failed transactions",
  description: "Groups failed payments in a date range by failure code, processor, payment method and day, and finds customers with repeated failures. Explanations are computed from stored codes, not generated.",
  module: "transactions",
  inputSchema: z.object({ dateRange: OptionalDateRange }),
  outputSchema: z.object({
    total: z.number(),
    amountCents: z.number(),
    range: z.object({ from: z.string(), to: z.string(), label: z.string() }),
    byCode: z.array(BreakdownRow),
    byProcessor: z.array(BreakdownRow),
    byMethod: z.array(BreakdownRow),
    byDay: z.array(BreakdownRow),
    repeatCustomers: z.array(BreakdownRow),
    findings: z.array(z.string()),
  }),
  permissions: ["transactions:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: () => "Failure causes ranked by count, with processor and day breakdowns",
  async execute(input, ctx) {
    const range = resolveDateRange(input.dateRange ?? { preset: "last_7_days", from: null, to: null }, ctx.now)
    const breakdown = await failedTransactionBreakdown(ctx.db, range.from, range.to)
    const findings: string[] = []
    const top = breakdown.byCode[0]
    if (top) findings.push(`${top.code.replaceAll("_", " ")} is the leading cause: ${plural(top.count, "failure")} (${Math.round((top.count / Math.max(breakdown.total, 1)) * 100)}%).`)
    const processor = breakdown.byProcessor[0]
    if (processor && breakdown.total >= 5 && processor.count / breakdown.total >= 0.5) findings.push(`${processor.processor} handled ${Math.round((processor.count / breakdown.total) * 100)}% of the failures; check that processor's status.`)
    const peak = [...breakdown.byDay].sort((a, b) => b.count - a.count)[0]
    const average = breakdown.total / Math.max(breakdown.byDay.length, 1)
    if (peak && peak.count >= 2 * average && peak.count >= 4) findings.push(`Failures spiked on ${peak.day} (${peak.count}, against an average of ${average.toFixed(1)} a day).`)
    if (breakdown.repeatCustomers.length) findings.push(`${plural(breakdown.repeatCustomers.length, "customer")} failed more than once; consider reaching out to them.`)
    if (!breakdown.total) findings.push(`No failed transactions in ${range.label}.`)
    return {
      output: { ...breakdown, range: { from: range.fromDay, to: range.toDay, label: range.label }, findings },
      effects: { summary: `Analyzed ${plural(breakdown.total, "failed transaction")} (${money(breakdown.amountCents)}) in ${range.label}.` },
    }
  },
  async verify(_input, output) {
    const sum = output.byCode.reduce((total, row) => total + row.count, 0)
    return { ok: sum === output.total, expected: output.total, actual: sum, message: sum === output.total ? "Cause counts add up to the total." : "Cause counts do not add up to the total." }
  },
})
