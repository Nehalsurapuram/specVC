import { and, eq } from "drizzle-orm"
import { z } from "zod"

import { PAGES } from "@/lib/app-actions/schema"
import * as t from "@/lib/db/schema"
import { newId } from "@/lib/queries/common"
import { countExport, EXPORT_LIMIT, EXPORT_RESOURCES, EXPORTS } from "@/lib/queries/exports"
import { getReport, monthPeriod, reportCsvRows, reportFilename, reportProblems, salesReport } from "@/lib/queries/reports"
import { DEFAULT_RETRY, WorkflowError } from "@/lib/workflow/errors"

import { money, plural, RecordId } from "./shared"
import { defineTool } from "./types"

export const generateReport = defineTool({
  name: "generateReport",
  example: "Generate a monthly sales report.",
  title: "Generate a sales report",
  description: "Builds a monthly sales report (revenue, orders, average order, failed orders and payments, refunds, channels, daily trend, top products) from stored records and saves it on the Reports page.",
  module: "reports",
  inputSchema: z.object({ type: z.literal("monthly_sales").default("monthly_sales"), period: z.enum(["this_month", "last_month"]).default("this_month") }),
  outputSchema: z.object({ reportId: z.string(), title: z.string(), summary: z.string(), revenueCents: z.number(), orders: z.number(), periodLabel: z.string(), highlights: z.array(z.string()) }),
  permissions: ["reports:generate"],
  risk: "low",
  kind: "write",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 15_000,
  expectedResult: (input) => `A saved monthly sales report for ${input.period === "this_month" ? "this month" : "last month"}`,
  async execute(input, ctx) {
    const [existing] = await ctx.db.select().from(t.reports).where(eq(t.reports.idempotencyKey, ctx.idempotencyKey)).limit(1)
    const period = monthPeriod(ctx.now, input.period === "last_month" ? -1 : 0)
    const data = existing ? (existing.data as Awaited<ReturnType<typeof salesReport>>) : await salesReport(ctx.db, period.start, period.end, period.label, ctx.now)
    const highlights = [
      `Revenue ${money(data.revenueCents)} from ${plural(data.orders, "order")} (average ${money(data.averageOrderCents)}).`,
      data.revenueChange === null ? "No comparable revenue in the previous period." : `${data.revenueChange >= 0 ? "Up" : "Down"} ${Math.abs(data.revenueChange * 100).toFixed(1)}% on the same days of the previous month.`,
      `${plural(data.failedOrders, "failed order")}, ${plural(data.cancelledOrders, "cancellation")}; payment success rate ${data.paymentSuccessRate === null ? "n/a" : `${(data.paymentSuccessRate * 100).toFixed(1)}%`}.`,
      ...(data.topProducts[0] ? [`Top product: ${data.topProducts[0].name} (${money(data.topProducts[0].revenueCents)}).`] : []),
    ]
    const title = `Monthly sales report: ${period.label}${data.partial ? " (month to date)" : ""}`
    const summary = highlights.join(" ")
    let reportId = existing?.id
    if (!reportId) {
      reportId = newId("rpt")
      await ctx.db
        .insert(t.reports)
        .values({ id: reportId, title, type: "monthly_sales", periodStart: period.start, periodEnd: period.end, summary, data, createdBy: ctx.actor.id, workflowId: ctx.workflowId ?? null, idempotencyKey: ctx.idempotencyKey, createdAt: ctx.now })
        .onConflictDoNothing({ target: t.reports.idempotencyKey })
      const [row] = await ctx.db.select({ id: t.reports.id }).from(t.reports).where(eq(t.reports.idempotencyKey, ctx.idempotencyKey)).limit(1)
      reportId = row?.id ?? reportId
    }
    return {
      output: { reportId, title, summary, revenueCents: data.revenueCents, orders: data.orders, periodLabel: period.label, highlights },
      effects: { summary: `Saved "${title}".`, newState: { reportId }, actions: [{ type: "refresh", resources: ["reports"] }] },
    }
  },
  postcondition: (_input, output) => ({
    read: { tool: "readRecords", input: { resource: "reports", ids: [output.reportId] } },
    field: "saved revenue",
    expected: money(output.revenueCents),
    actual: (read) => {
      const record = (read as { records: { revenueCents: number | null }[] }).records[0]
      return record ? (record.revenueCents === null ? "no totals" : money(record.revenueCents)) : "missing"
    },
  }),
  async compensate(_input, output, ctx) {
    await ctx.db.delete(t.reports).where(and(eq(t.reports.id, output.reportId), eq(t.reports.workflowId, ctx.workflowId ?? "")))
    return { summary: `Removed report ${output.reportId}.` }
  },
})

const EXPORT_PAGE = { transactions: "transactions", orders: "orders", customers: "customers", inventory: "inventory", tickets: "tickets" } as const
const paramValue = z.string().max(600).regex(/^[\p{L}\p{N} _.,:@'&+-]*$/u)

export const exportCSV = defineTool({
  name: "exportCSV",
  example: "Show pending orders and export them as CSV.",
  title: "Export as CSV",
  description: "Exports a module's records as a CSV download, with the same filters the page uses (for example status=pending) or a selection of ids. At most 5,000 rows.",
  module: "reports",
  inputSchema: z.object({ resource: z.enum(EXPORT_RESOURCES), params: z.record(z.string().regex(/^[a-zA-Z]{1,20}$/), paramValue).default({}), ids: z.array(RecordId).max(200).default([]) }),
  outputSchema: z.object({ url: z.string(), filename: z.string(), rowCount: z.number(), truncated: z.boolean() }),
  permissions: ["data:export"],
  inputPermissions: (input) => [EXPORTS[input.resource].permission],
  risk: "low",
  kind: "ui",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: (input) => `A CSV file of ${input.resource}`,
  async preconditions(input) {
    const allowed: readonly string[] = PAGES[EXPORT_PAGE[input.resource]].params
    const unknown = Object.keys(input.params).filter((key) => !allowed.includes(key))
    return unknown.length ? { ok: false, kind: "precondition_failed", reason: `Unknown filter for ${input.resource}: ${unknown.join(", ")}.` } : { ok: true }
  },
  async execute(input, ctx) {
    const params: Record<string, string> = { ...input.params }
    if (input.ids.length) params.selected = input.ids.join(",")
    const total = await countExport(ctx.db, input.resource, params)
    if (total === 0) throw new WorkflowError("precondition_failed", `No ${input.resource} match the export filters; nothing to download.`)
    const stamp = ctx.now.toISOString().slice(0, 10)
    const filename = `${input.resource}-${Object.values(input.params).join("-").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 40) || "all"}-${stamp}.csv`.replace(/-+/g, "-")
    // Spaces as %20, not "+": the download action only accepts percent-encoding (lib/app-actions/schema.ts).
    const url = `/api/export/${input.resource}?${new URLSearchParams(params).toString().replaceAll("+", "%20")}`
    return {
      output: { url, filename, rowCount: Math.min(total, EXPORT_LIMIT), truncated: total > EXPORT_LIMIT },
      effects: { summary: `Prepared ${filename} with ${plural(Math.min(total, EXPORT_LIMIT), "row")}${total > EXPORT_LIMIT ? ` (first ${EXPORT_LIMIT} of ${total})` : ""}.`, actions: [{ type: "download", url, filename }] },
    }
  },
  async verify(input, output, ctx) {
    const params: Record<string, string> = { ...input.params }
    if (input.ids.length) params.selected = input.ids.join(",")
    const total = await countExport(ctx.db, input.resource, params)
    const ok = Math.min(total, EXPORT_LIMIT) === output.rowCount
    return { ok, expected: output.rowCount, actual: total, message: ok ? `The export matches ${plural(total, "record")}.` : "The record count changed while the export was prepared." }
  },
})

export const exportReportCSV = defineTool({
  name: "exportReportCSV",
  example: "Generate a monthly sales report and export it as CSV.",
  title: "Export a report as CSV",
  description: "Prepares a CSV download of one saved report (summary, channels, daily trend, top products) after checking that its stored totals add up.",
  module: "reports",
  inputSchema: z.object({ reportId: RecordId }),
  outputSchema: z.object({ url: z.string(), filename: z.string(), rowCount: z.number(), reportId: z.string() }),
  permissions: ["reports:read", "data:export"],
  risk: "low",
  kind: "ui",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: () => "A CSV file of the saved report",
  async execute(input, ctx) {
    const report = await getReport(ctx.db, input.reportId)
    if (!report) throw new WorkflowError("not_found", `No saved report ${input.reportId}.`)
    const problems = reportProblems(report.data)
    if (problems.length) throw new WorkflowError("verification_failed", `The report cannot be exported: ${problems.join(" ")}`)
    const rowCount = reportCsvRows(report).length - 1
    const filename = reportFilename(report)
    const url = `/api/export/report?id=${report.id}`
    return {
      output: { url, filename, rowCount, reportId: report.id },
      effects: { summary: `Prepared ${filename} with ${plural(rowCount, "row")}.`, actions: [{ type: "download", url, filename }] },
    }
  },
  async verify(input, output, ctx) {
    const report = await getReport(ctx.db, input.reportId)
    const rows = report && !reportProblems(report.data).length ? reportCsvRows(report).length - 1 : 0
    const ok = rows > 0 && rows === output.rowCount
    return { ok, expected: output.rowCount, actual: rows, message: ok ? `The CSV has ${plural(rows, "row")} and the report's totals add up.` : "The saved report changed or no longer adds up." }
  },
})
