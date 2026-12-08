import { MockLanguageModelV4 } from "ai/test"
import { and, asc, eq, sql } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

import { AppActionSchema } from "@/lib/app-actions/schema"
import { loadActor } from "@/lib/auth/actor"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { createTestDatabase } from "@/lib/db/testing"
import { amountIn, reportPeriodIn, unappliedConditions } from "@/lib/intent/conditions"
import { interpret, type InterpretResult } from "@/lib/intent/interpret"
import { interpreterDiagnostics, type ConfiguredModel } from "@/lib/intent/llm"
import { interpretWithRules } from "@/lib/intent/rules"
import { EMPTY_FILTERS, type Intent } from "@/lib/intent/schema"
import { buildPlan, intendedRisk } from "@/lib/planner"
import { completedRunCount } from "@/lib/metrics/templates"
import { dashboardData } from "@/lib/queries/dashboard"
import { reportCsvRows, reportProblems, type SalesReportData } from "@/lib/queries/reports"
import { listWorkflows } from "@/lib/queries/workflows"
import { runToolDirect } from "@/lib/tools/run-direct"
import { generateReport } from "@/lib/tools/reports"
import type { Actor } from "@/lib/tools/types"
import { answerClarification, createWorkflow } from "@/lib/workflow/create"
import { runWorkflow, type EngineOptions } from "@/lib/workflow/engine"
import { sentence } from "@/features/intent/text"
import { parsePresentationSince } from "@/features/overview/presentation"

/**
 * Regression tests for the final stabilization pass (P1–P7): which interpreter
 * read each run, paraphrases and preserved conditions, conditions no tool can
 * apply, risk while a question is open, report CSV export and idempotency,
 * navigation skipped when the app is not updated, and dashboard counts.
 */

let handle: DatabaseHandle
let manager: Actor
let viewer: Actor
const fast: EngineOptions = { sleep: async () => {}, random: () => 0.5 }
const NOW = new Date()

const rules = (command: string): InterpretResult => ({ command, intent: interpretWithRules(command), proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null })
const plan = (command: string, actor: Actor = manager) => createWorkflow(handle.db, actor, rules(command), { simulateFailure: false, now: NOW })
const run = (id: string, options: EngineOptions = {}, actor: Actor = manager) => runWorkflow(handle.db, actor, id, () => {}, new AbortController().signal, { ...fast, ...options })
const workflowRow = async (id: string) => (await handle.db.select().from(t.workflows).where(eq(t.workflows.id, id)))[0]
const steps = (id: string) => handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, id)).orderBy(asc(t.workflowSteps.position))
const audit = (id: string) => handle.db.select().from(t.auditLogs).where(eq(t.auditLogs.workflowId, id)).orderBy(asc(t.auditLogs.id))

function scripted(reply: unknown): ConfiguredModel {
  const model = new MockLanguageModelV4({
    doGenerate: async () =>
      ({
        content: [{ type: "text", text: JSON.stringify(reply) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
        warnings: [],
      }) as never,
  })
  return { provider: "openai", modelId: "scripted", label: "llm:test:scripted", model }
}

function intent(overrides: Partial<Intent>): Intent {
  return {
    objective: "Scripted objective",
    module: "dashboard",
    operation: "analyze",
    additionalOperations: [],
    entities: [],
    filters: EMPTY_FILTERS,
    limit: null,
    targetStatus: null,
    constraints: [],
    expectedOutput: "records",
    missingInformation: [],
    requiredPermissions: [],
    riskLevel: "low",
    needsClarification: false,
    clarificationQuestion: null,
    confidence: 0.9,
    ...overrides,
  }
}

beforeAll(async () => {
  handle = await createTestDatabase()
  manager = (await loadActor(handle.db, "usr_manager"))!
  viewer = (await loadActor(handle.db, "usr_viewer"))!
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

describe("P1. interpreter: model runs are labelled, rule runs never are", () => {
  const saved = { ...process.env }
  afterEach(() => {
    for (const key of ["AI_PROVIDER", "ANTHROPIC_API_KEY", "AI_MODEL"]) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })

  it("stores the model's label on a run the model interpreted", async () => {
    const model = scripted({ intent: intent({ objective: "Pending orders", module: "orders", operation: "search", filters: { ...EMPTY_FILTERS, status: ["pending"] } }), proposedPlan: [] })
    const interpreted = await interpret("Which orders are still waiting to be processed?", undefined, { model })
    const created = await createWorkflow(handle.db, manager, interpreted, { simulateFailure: false, now: NOW })
    expect((await workflowRow(created.id)).interpreter).toBe("llm:test:scripted")
  })

  it("labels a fallback run as the rule interpreter, with the reason", async () => {
    const broken = new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: "text", text: "not json" }], finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] }) as never })
    const interpreted = await interpret("Show pending orders", undefined, { model: { provider: "openai", modelId: "broken", label: "llm:test:broken", model: broken } })
    expect(interpreted.interpreter).toBe("rules")
    expect(interpreted.fallbackReason).toMatch(/rule interpreter/)
    const created = await createWorkflow(handle.db, manager, interpreted, { simulateFailure: false, now: NOW })
    expect((await workflowRow(created.id)).interpreter).toBe("rules")
  })

  it("reports the setup problem by variable name and never the key's value", () => {
    delete process.env.AI_PROVIDER
    expect(interpreterDiagnostics()).toMatchObject({ active: "rules", requestedProvider: "none", configured: false })
    expect(interpreterDiagnostics().problem).toMatch(/AI_PROVIDER is not set/)

    process.env.AI_PROVIDER = "anthropic"
    delete process.env.ANTHROPIC_API_KEY
    expect(interpreterDiagnostics()).toMatchObject({ configured: false, keyVariable: "ANTHROPIC_API_KEY", keyPresent: false })
    expect(interpreterDiagnostics().problem).toMatch(/ANTHROPIC_API_KEY is not set/)

    process.env.ANTHROPIC_API_KEY = "sk-ant-test-DO-NOT-LEAK-123"
    process.env.AI_MODEL = "claude-sonnet-5-5"
    const diagnostics = interpreterDiagnostics()
    expect(diagnostics).toMatchObject({ active: "llm:anthropic:claude-sonnet-5-5", configured: true, keyPresent: true, problem: null })
    expect(JSON.stringify(diagnostics)).not.toContain("DO-NOT-LEAK")
  })
})

describe("P2. paraphrases map to the same plans", () => {
  const cases: [string, string, string[]][] = [
    ["Find customers with unresolved support tickets", "customers", ["getCustomerDetails", "navigateToPage"]],
    ["Which customers still have open complaints?", "customers", ["getCustomerDetails", "navigateToPage"]],
    ["Show customers whose support issues haven't been resolved", "customers", ["getCustomerDetails", "navigateToPage"]],
    ["Investigate failed orders", "orders", ["analyzeFailedOrders", "navigateToPage"]],
    ["Why are our orders failing?", "orders", ["analyzeFailedOrders", "navigateToPage"]],
    ["Show unsuccessful transactions", "transactions", ["searchTransactions", "filterTransactions"]],
    ["Which products are running low on stock?", "inventory", ["checkInventory", "navigateToPage"]],
    ["Generate last month's sales report", "reports", ["generateReport", "navigateToPage"]],
  ]
  it.each(cases)("%s", async (command, module, tools) => {
    const created = await plan(command)
    expect(created.status).toBe("planned")
    expect(created.plan.steps.map((step) => step.tool)).toEqual(tools)
    const [workflow] = await handle.db.select().from(t.workflows).where(eq(t.workflows.id, created.id))
    expect((workflow.intent as Intent).module).toBe(module)
  })

  it("keeps the status in paraphrases of failed transactions and orders", () => {
    expect(buildPlan(interpretWithRules("Show unsuccessful transactions"), []).plan.steps[0].input).toMatchObject({ status: ["failed"] })
    expect(buildPlan(interpretWithRules("Show me payments that bounced"), []).plan.steps[0].input).toMatchObject({ status: ["failed"] })
    expect(buildPlan(interpretWithRules("Show unsuccessful orders"), []).plan.steps[0].input).toMatchObject({ status: ["failed"] })
    expect((buildPlan(interpretWithRules("Generate last month's sales report"), []).plan.steps[0].input as { period: string }).period).toBe("last_month")
  })
})

describe("P2. conditions are kept, or asked about, never dropped", () => {
  it("applies payment method, channel, category and segment", () => {
    expect(buildPlan(interpretWithRules("card transactions from last week"), []).plan.steps[0].input).toMatchObject({ method: ["card"], dateRange: { preset: "last_7_days" } })
    expect(buildPlan(interpretWithRules("pending orders from the web channel"), []).plan.steps[0].input).toMatchObject({ status: ["pending"], channel: ["web"] })
    const inventory = buildPlan(interpretWithRules("Low stock items in the Displays category"), []).plan.steps
    expect(inventory[0].input).toMatchObject({ category: "Displays" })
    expect(inventory[1].input).toMatchObject({ params: { stock: "low,out", category: "Displays" } })
    expect(buildPlan(interpretWithRules("Show enterprise customers"), []).plan.steps[0].input).toMatchObject({ params: { segment: "enterprise" } })
  })

  it("resolves a named customer to one id before searching", async () => {
    const created = await plan("Show me Ravi Patel's orders")
    expect(created.status).toBe("planned")
    expect(created.plan.steps[0].input).toMatchObject({ customerId: "cus_ravi01" })
  })

  it("asks which customer when a name matches two, then filters on the chosen one", async () => {
    const created = await plan("Show Ravi's orders")
    expect(created.status).toBe("needs_clarification")
    expect(created.clarification?.field).toBe("customer")
    expect(created.clarification?.options.map((option) => option.value).sort()).toEqual(["cus_ravi01", "cus_ravi02"])
    const answered = await answerClarification(handle.db, manager, created.id, { value: "cus_ravi02" }, { now: NOW })
    expect(answered.status).toBe("planned")
    expect(answered.plan.steps[0].input).toMatchObject({ customerId: "cus_ravi02" })
  })

  it.each([
    ["failed transactions over $500", "amount"],
    ["orders above 1000 dollars that are pending", "amount"],
    ["failed orders in Germany", "country"],
    ["Low stock items in the Audio category", "category"],
    ["urgent unresolved tickets from enterprise customers", "segment"],
    ["customers who have not ordered in 90 days", "inactivity"],
  ])("asks before running without a condition no tool applies: %s", async (command, kind) => {
    expect(unappliedConditions(command, interpretWithRules(command)).map((condition) => condition.kind)).toContain(kind)
    const created = await plan(command)
    expect(created.status).toBe("needs_clarification")
    expect(created.clarification?.field).toBe("conditions")
    expect(created.plan.steps).toHaveLength(0)
    expect(await steps(created.id)).toHaveLength(0)
  })

  it("runs without the condition only when the user says so, and says so in the objective", async () => {
    const created = await plan("failed transactions over $500")
    const answered = await answerClarification(handle.db, manager, created.id, { value: "without-conditions" }, { now: NOW })
    expect(answered.status).toBe("planned")
    const stored = (await workflowRow(created.id)).intent as Intent
    expect(stored.objective).toMatch(/\(without: over \$500\)/)
    expect(stored.constraints.join(" ")).toMatch(/Not applied/)
    expect(answered.plan.steps[0].input).toMatchObject({ status: ["failed"] })
  })

  it("asks about a model's amount filter too (the check runs for every interpreter)", async () => {
    const model = scripted({ intent: intent({ objective: "Big failed payments", module: "transactions", operation: "search", filters: { ...EMPTY_FILTERS, status: ["failed"], minAmountCents: 50_000 } }), proposedPlan: [] })
    const interpreted = await interpret("Big failed payments please", undefined, { model })
    const created = await createWorkflow(handle.db, manager, interpreted, { simulateFailure: false, now: NOW })
    expect(created.status).toBe("needs_clarification")
    expect(created.clarification?.field).toBe("conditions")
  })

  it("parses amounts both ways", () => {
    expect(amountIn("over $500")).toMatchObject({ minAmountCents: 50_000, maxAmountCents: null })
    expect(amountIn("under 1,000 dollars")).toMatchObject({ minAmountCents: null, maxAmountCents: 100_000 })
    expect(amountIn("Show pending orders")).toBeNull()
  })
})

describe("P2. report periods", () => {
  const december = new Date("2026-12-08T10:00:00Z")
  it("maps a named month to this or last month and anything else to a question", () => {
    expect(reportPeriodIn("Sales report for November", december)).toEqual({ preset: "last_month", other: null })
    expect(reportPeriodIn("Sales report for December", december)).toEqual({ preset: "this_month", other: null })
    expect(reportPeriodIn("Sales report for March", december).other).toBe("March")
    expect(reportPeriodIn("Sales report for last quarter", december).other).toBe("last quarter")
    expect(reportPeriodIn("Sales report for November 2025", december).other).toBe("November 2025")
  })

  it("asks which month for a quarter instead of reporting on this month", async () => {
    const created = await plan("Generate the sales report for last quarter")
    expect(created.status).toBe("needs_clarification")
    expect(created.clarification?.field).toBe("dateRange")
    expect(created.clarification?.options.map((option) => option.value)).toEqual(["this_month", "last_month"])
  })
})

describe("P3. risk comes from the registry, also while a question is open", () => {
  it("shows a cancellation as high risk while asking which order", async () => {
    const created = await plan("Cancel Ravi's order")
    expect(created.status).toBe("needs_clarification")
    expect(created.clarification?.field).toBe("order")
    expect(created.clarification?.options).toHaveLength(2)
    expect(created.plan.riskLevel).toBe("high")
    expect((await workflowRow(created.id)).riskLevel).toBe("high")

    const answered = await answerClarification(handle.db, manager, created.id, { value: created.clarification!.options[0].value }, { now: NOW })
    expect(answered.status).toBe("planned")
    expect(answered.plan.riskLevel).toBe("high")
    expect(await run(created.id)).toBe("awaiting_approval")
  })

  it("ignores a model that calls the cancellation low risk", async () => {
    const model = scripted({ intent: intent({ objective: "Cancel Ravi's order", module: "orders", operation: "update", entities: [{ type: "customer", reference: "Ravi" }], targetStatus: "cancelled", riskLevel: "low" }), proposedPlan: [] })
    const created = await createWorkflow(handle.db, manager, await interpret("Cancel Ravi's order", undefined, { model }), { simulateFailure: false, now: NOW })
    expect(created.status).toBe("needs_clarification")
    expect(created.plan.riskLevel).toBe("high")
  })

  it("takes the highest possible risk when the target status is not known yet", () => {
    expect(intendedRisk(intent({ module: "orders", operation: "update", entities: [{ type: "customer", reference: "Ravi" }] }))).toBe("high")
    expect(intendedRisk(intent({ module: "orders", operation: "update", targetStatus: "shipped" }))).toBe("medium")
    expect(intendedRisk(interpretWithRules("Show pending orders"))).toBe("low")
  })
})

describe("P4. report export", () => {
  it("generates the report and a CSV of that report, whose totals add up", async () => {
    const created = await plan("Generate a monthly sales report and export it as CSV")
    expect(created.status).toBe("planned")
    expect(created.plan.steps.map((step) => step.tool)).toEqual(["generateReport", "navigateToPage", "exportReportCSV"])
    expect(await run(created.id)).toBe("completed")
    const rows = await steps(created.id)
    const exported = rows.find((row) => row.tool === "exportReportCSV")!
    expect(exported.status).toBe("completed")
    const output = exported.output as { url: string; filename: string; rowCount: number; reportId: string }
    expect(output.url).toBe(`/api/export/report?id=${output.reportId}`)
    expect(AppActionSchema.safeParse({ type: "download", url: output.url, filename: output.filename }).success).toBe(true)

    const [report] = await handle.db.select().from(t.reports).where(eq(t.reports.id, output.reportId))
    expect(reportProblems(report.data)).toEqual([])
    const csv = reportCsvRows({ title: report.title, data: report.data })
    expect(csv[0]).toEqual(["Section", "Item", "Orders", "Units", "Revenue (USD)", "Value"])
    expect(csv.length - 1).toBe(output.rowCount)
    const data = report.data as SalesReportData
    expect(csv.find((row) => row[1] === "Revenue")?.[4]).toBe((data.revenueCents / 100).toFixed(2))
  })

  it("refuses to export a report whose stored totals do not add up", () => {
    expect(reportProblems({ revenueCents: 100, orders: 1, byDay: [{ day: "2026-12-01", orders: 1, revenueCents: 90 }], byChannel: [{ channel: "web", orders: 1, revenueCents: 100 }], topProducts: [] })).not.toEqual([])
    expect(reportProblems(null)).not.toEqual([])
  })

  it("needs data:export on the server: a viewer cannot export a report", async () => {
    const [report] = await handle.db.select().from(t.reports).limit(1)
    await expect(runToolDirect(handle.db, viewer, "exportReportCSV", { reportId: report.id })).rejects.toMatchObject({ kind: "permission_denied" })
  })

  it("does not create a second report when a step is retried", async () => {
    const before = await handle.db.select({ n: sql<number>`count(*)::int` }).from(t.reports)
    const ctx = { db: handle.db, actor: manager, idempotencyKey: "wf_retry:s1:abc", now: NOW, signal: new AbortController().signal, log: () => {} }
    const first = await generateReport.execute({ type: "monthly_sales", period: "this_month" }, ctx)
    const second = await generateReport.execute({ type: "monthly_sales", period: "this_month" }, ctx)
    expect(second.output.reportId).toBe(first.output.reportId)
    const after = await handle.db.select({ n: sql<number>`count(*)::int` }).from(t.reports)
    expect(after[0].n).toBe(before[0].n + 1)
  })

  it("recovers from a transient failure with exactly one report for the run", async () => {
    const created = await createWorkflow(handle.db, manager, rules("Generate a monthly sales report"), { simulateFailure: true, now: NOW })
    expect(await run(created.id)).toBe("completed")
    const saved = await handle.db.select().from(t.reports).where(eq(t.reports.workflowId, created.id))
    expect(saved).toHaveLength(1)
    expect((await audit(created.id)).map((row) => row.action)).toContain("tool.retry")
  })
})

describe("P5. navigation that is not applied is skipped, not completed", () => {
  it("marks the step skipped with the reason in the step, the log and the audit trail", async () => {
    const created = await plan("Show pending orders")
    expect(await run(created.id, { applyActions: false })).toBe("completed")
    const [search, navigate] = await steps(created.id)
    expect(search.status).toBe("completed")
    expect(navigate.status).toBe("skipped")
    expect((navigate.output as { _skipped?: string; _summary?: string; href?: string })._skipped).toBe("auto_navigation_off")
    expect((navigate.output as { _summary: string })._summary).toMatch(/^Did not open Orders/)

    const rows = await audit(created.id)
    const forStep = rows.filter((row) => row.stepId === navigate.id)
    expect(forStep.map((row) => [row.action, row.status])).toEqual([["step.skipped", "cancelled"]])
    expect(JSON.stringify(forStep[0].params)).toMatch(/auto-navigation off/)
    const logs = await handle.db.select().from(t.executionLogs).where(and(eq(t.executionLogs.workflowId, created.id), eq(t.executionLogs.event, "step.skipped")))
    expect(logs).toHaveLength(1)
  })

  it("still completes the step when the app is updated", async () => {
    const created = await plan("Show pending orders")
    expect(await run(created.id)).toBe("completed")
    expect((await steps(created.id)).map((row) => row.status)).toEqual(["completed", "completed"])
  })
})

describe("P6. dashboard and metrics", () => {
  it("presentation mode hides earlier runs from the dashboard only", async () => {
    const auditBefore = await handle.db.select({ n: sql<number>`count(*)::int` }).from(t.auditLogs)
    const all = await dashboardData(handle.db, "30d", new Date(), null)
    expect(all.workflows.runs).toBeGreaterThan(0)
    expect(all.runsSince).toBeNull()
    const since = new Date()
    const presenting = await dashboardData(handle.db, "30d", new Date(since.getTime() + 1), null, { runsSince: since })
    expect(presenting.workflows.runs).toBe(0)
    expect(presenting.recent).toEqual([])
    expect(presenting.runsSince).toBe(since.toISOString())
    // A start time ahead of the server clock (browser clock skew) still hides earlier runs.
    const skewed = await dashboardData(handle.db, "30d", new Date(), null, { runsSince: new Date(Date.now() + 5_000) })
    expect(skewed.workflows.runs).toBe(0)
    expect(skewed.recent).toEqual([])
    // Nothing was deleted: history and the audit trail are unchanged.
    expect((await listWorkflows(handle.db, { page: 1, pageSize: 1, filters: {}, sort: [] } as never, null)).total).toBeGreaterThan(0)
    const auditAfter = await handle.db.select({ n: sql<number>`count(*)::int` }).from(t.auditLogs)
    expect(auditAfter[0].n).toBeGreaterThanOrEqual(auditBefore[0].n)
  })

  it("accepts a well-formed start time for presentation mode, clamping one ahead of the server clock", () => {
    const now = new Date("2026-12-08T12:00:00.000Z")
    expect(parsePresentationSince("2026-12-08T11:00:00.000Z", now)?.toISOString()).toBe("2026-12-08T11:00:00.000Z")
    // A browser clock ahead of the server's: counted from the server's now, not ignored.
    expect(parsePresentationSince("2026-12-08T12:00:02.000Z", now)?.toISOString()).toBe(now.toISOString())
    expect(parsePresentationSince("yesterday", now)).toBeNull()
    expect(parsePresentationSince(undefined, now)).toBeNull()
  })

  it("labels each recent run with the interpreter that read it", async () => {
    const data = await dashboardData(handle.db, "30d", new Date(), null)
    expect(data.recent.length).toBeGreaterThan(0)
    for (const run of data.recent) expect(run.interpreter === "rules" || run.interpreter.startsWith("llm:")).toBe(true)
  })

  it("counts completed runs the way Execution History does", async () => {
    const [direct] = await handle.db.select({ n: sql<number>`count(*)::int` }).from(t.workflows).where(eq(t.workflows.status, "completed"))
    expect(await completedRunCount(handle.db, null)).toBe(direct.n)
  })

  it("writes one full stop after a fragment that already ends with one", () => {
    expect(sentence("Needs confirmation because it commits purchasing work.")).toBe("Needs confirmation because it commits purchasing work.")
    expect(sentence("Find the matching orders")).toBe("Find the matching orders.")
  })
})
