import { readFileSync } from "node:fs"

import { and, asc, eq, notInArray } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { describeNavigation } from "@/lib/app-actions/schema"
import { loadActor } from "@/lib/auth/actor"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { NAMESAKES } from "@/lib/db/seed-data"
import { createTestDatabase } from "@/lib/db/testing"
import { interpret, type InterpretResult } from "@/lib/intent/interpret"
import { describeModelFailure, modelSetupProblem, modelTimeoutMs } from "@/lib/intent/llm"
import { interpretWithRules } from "@/lib/intent/rules"
import { overviewPeriod, workflowMetrics } from "@/lib/queries/overview"
import { getWorkflowDetail, listWorkflows } from "@/lib/queries/workflows"
import type { Actor } from "@/lib/tools/types"
import { createWorkflow } from "@/lib/workflow/create"
import { decideConfirmation, retryWorkflow, runWorkflow, type EngineOptions } from "@/lib/workflow/engine"
import type { WorkflowEvent } from "@/lib/workflow/events"
import { APPROVAL_EXPIRED_MESSAGE, expireStaleApprovals } from "@/lib/workflow/expiry"
import { workflowCaption } from "@/features/overview/workflow-caption"
import type { WorkflowView } from "@/features/intent/types"

/**
 * Regression tests for the production bug report (one describe per bug). The
 * Studio's run store is exercised with its HTTP helpers replaced by the real
 * server functions' results, so the client and server halves are checked together.
 */

const http = vi.hoisted(() => ({ getJson: vi.fn(), postJson: vi.fn() }))
vi.mock("@/lib/client/fetch", () => ({
  ApiRequestError: class ApiRequestError extends Error {},
  getJson: http.getJson,
  postJson: http.postJson,
}))

const { messageFor, runProgress, stepState, useRunStore } = await import("@/features/intent/run-store")

let handle: DatabaseHandle
let manager: Actor
const fast: EngineOptions = { sleep: async () => {}, random: () => 0.5 }
const interpreted = (command: string): InterpretResult => ({ command, intent: { ...interpretWithRules(command), confidence: 0.9 }, proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null })
const plan = (command: string) => createWorkflow(handle.db, manager, interpreted(command), { simulateFailure: false, now: new Date() })
async function run(id: string, options: EngineOptions = {}) {
  const events: WorkflowEvent[] = []
  const status = await runWorkflow(handle.db, manager, id, (event) => events.push(event), new AbortController().signal, { ...fast, ...options })
  return { status, events }
}
/** The workflow as the browser receives it from GET /api/workflows/:id (dates become strings). */
const view = async (id: string) => JSON.parse(JSON.stringify(await getWorkflowDetail(handle.db, id))) as WorkflowView
const audit = (id: string) => handle.db.select().from(t.auditLogs).where(eq(t.auditLogs.workflowId, id)).orderBy(asc(t.auditLogs.id))

/** A pending order that no other test touches (the two Ravi orders belong to the clarification tests). */
let pendingOrders: string[] = []
const nextPendingOrder = () => pendingOrders.shift()!

/** Plans "Cancel order …" and runs it to its approval gate. */
async function awaitingApproval() {
  const created = await plan(`Cancel order ${nextPendingOrder()}`)
  expect(created.status).toBe("planned")
  expect((await run(created.id)).status).toBe("awaiting_approval")
  const [confirmation] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.workflowId, created.id))
  return { id: created.id, confirmation }
}

beforeAll(async () => {
  handle = await createTestDatabase()
  manager = (await loadActor(handle.db, "usr_manager"))!
  const rows = await handle.db
    .select({ number: t.orders.number })
    .from(t.orders)
    .where(and(eq(t.orders.status, "pending"), notInArray(t.orders.customerId, NAMESAKES.map((namesake) => namesake.id))))
    .orderBy(asc(t.orders.number))
    .limit(10)
  pendingOrders = rows.map((row) => row.number)
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

beforeEach(() => {
  useRunStore.getState().reset()
  useRunStore.setState({ autoApply: true, dispatcher: null })
  http.getJson.mockReset()
  http.postJson.mockReset()
})

describe("1. stale approval status after rejection", () => {
  it("shows the rejected step as skipped and the run as cancelled, not still awaiting approval", async () => {
    const { id, confirmation } = await awaitingApproval()
    const pending = await view(id)
    // The browser state while the approval card is up: the stream left the step "awaiting approval".
    useRunStore.setState({
      workflow: pending,
      status: "awaiting_approval",
      phase: "settled",
      live: { s1: { status: "awaiting_approval", attempt: 1, maxAttempts: 1 } },
      confirmation: { confirmationId: confirmation.id, stepKey: "s1", riskLevel: "high", summary: confirmation.summary, details: null, expiresAt: confirmation.expiresAt.toISOString() },
    })
    http.postJson.mockImplementation(async () => decideConfirmation(handle.db, manager, id, confirmation.id, "rejected"))
    http.getJson.mockImplementation(async () => ({ workflow: await view(id) }))

    await useRunStore.getState().decide("rejected")

    const state = useRunStore.getState()
    expect(state.status).toBe("cancelled")
    expect(state.confirmation).toBeNull()
    expect(state.live.s1).toBeUndefined()
    expect(stepState(state.workflow, state.live, "s1").status).toBe("skipped")
    expect(state.message).toMatch(/Rejected by .*no changes were made/)
  })

  it("lets the stored steps win over an earlier stream whenever a run is loaded outside a stream", async () => {
    const { id, confirmation } = await awaitingApproval()
    await decideConfirmation(handle.db, manager, id, confirmation.id, "rejected")
    http.getJson.mockResolvedValue({ workflow: await view(id) })
    useRunStore.setState({ phase: "settled", live: { s1: { status: "awaiting_approval", attempt: 1, maxAttempts: 1 } } })
    await useRunStore.getState().load(id)
    expect(useRunStore.getState().live).toEqual({})
    expect(stepState(useRunStore.getState().workflow, useRunStore.getState().live, "s1").status).toBe("skipped")
  })
})

describe("2. workflow progress", () => {
  it("counts only steps that completed, and skipped steps only in a completed run", () => {
    expect(runProgress(["rolled_back", "skipped"], "rolled_back")).toEqual({ done: 0, total: 2, percent: 0 })
    expect(runProgress(["skipped", "skipped"], "cancelled")).toEqual({ done: 0, total: 2, percent: 0 })
    expect(runProgress(["completed", "failed", "skipped"], "failed")).toEqual({ done: 1, total: 3, percent: 33 })
    expect(runProgress(["completed", "skipped"], "completed")).toEqual({ done: 2, total: 2, percent: 100 })
    expect(runProgress([], "completed")).toEqual({ done: 0, total: 0, percent: 0 })
  })

  it("gives Execution History the same count as the Studio for every stored run", async () => {
    const list = await listWorkflows(handle.db, { page: 1, pageSize: 100, filters: {}, sort: [] } as never, null)
    expect(list.rows.length).toBeGreaterThan(0)
    for (const row of list.rows) {
      const steps = await handle.db.select({ status: t.workflowSteps.status }).from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, row.id))
      expect(row.completedSteps, row.id).toBe(runProgress(steps.map((step) => step.status as t.StepStatus), row.status as t.WorkflowStatus).done)
    }
  })
})

describe("3. navigation when the app is not updated automatically", () => {
  it("does not claim the page was opened when auto-navigation is off", async () => {
    const created = await plan("Show pending orders")
    const { status, events } = await run(created.id, { applyActions: false })
    expect(status).toBe("completed")
    const detail = await getWorkflowDetail(handle.db, created.id)
    const navigate = detail!.steps.find((step) => step.tool === "navigateToPage")!
    const summary = (navigate.output as { _summary: string })._summary
    expect(summary).toMatch(/^Did not open Orders \(status: pending\): updating the app is turned off/)
    expect((detail!.result as { summary: string }).summary).not.toMatch(/Opened/)
    expect(events.some((event) => event.type === "log" && /Opened Orders/.test(event.message))).toBe(false)
    // The link is still there to open by hand.
    expect((navigate.output as { href: string }).href).toBe("/orders?status=pending")
  })

  it("still says Opened when the app follows the run", async () => {
    const created = await plan("Show pending orders")
    await run(created.id)
    const detail = await getWorkflowDetail(handle.db, created.id)
    expect((detail!.result as { summary: string }).summary).toMatch(/Opened Orders \(status: pending\)\./)
  })
})

describe("4. complete execution result messages", () => {
  it("describes what a navigation shows instead of listing parameter names", () => {
    expect(describeNavigation({ page: "orders", params: { open: "ord_abc123", selected: "ord_abc123" } })).toBe("Orders (1 order highlighted and opened)")
    expect(describeNavigation({ page: "transactions", params: { status: "failed", from: "2026-12-01", to: "2026-12-07" } })).toBe("Transactions (status: failed; from 2026-12-01 to 2026-12-07)")
    expect(describeNavigation({ page: "tickets", params: { status: "open,in_progress", selected: "tck_a1b2c3,tck_d4e5f6" } })).toBe("Support Tickets (status: open, in progress; 2 tickets highlighted)")
    expect(describeNavigation({ page: "reports", params: { report: "rpt_abc123" } })).toBe("Reports (the new report selected)")
    expect(describeNavigation({ page: "overview", params: {} })).toBe("Overview")
    expect(describeNavigation({ page: "orders", params: { open: "ord_abc123", selected: "ord_abc123" } })).not.toMatch(/open, selected/)
  })

  it("puts the finished run's summary in the outcome line when it is loaded", () => {
    expect(messageFor({ status: "completed", error: null, result: { summary: "Found 3 orders. Opened Orders (status: pending)." } } as never, null)).toBe("Found 3 orders. Opened Orders (status: pending).")
    expect(messageFor({ status: "failed", error: { kind: "conflict", message: "Stopped.", retryable: false }, result: null } as never, "old")).toBe("Stopped.")
    expect(messageFor({ status: "running", error: null, result: null } as never, "Running")).toBe("Running")
  })
})

describe("5. reports appear after generation", () => {
  it("refreshes cached data from a run even when auto-navigation is off", async () => {
    const created = await plan("Generate a monthly sales report")
    const { events } = await run(created.id)
    const refresh = events.find((event) => event.type === "action" && event.action.type === "refresh")
    expect(refresh).toMatchObject({ action: { resources: ["reports"] } })

    // Replay the stream into the Studio with the toggle off.
    const body = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("")
    const fetchMock = vi.fn(async () => new Response(body, { headers: { "content-type": "text/event-stream" } }))
    vi.stubGlobal("fetch", fetchMock)
    http.getJson.mockImplementation(async () => ({ workflow: await view(created.id) }))
    const dispatched: string[] = []
    useRunStore.setState({ autoApply: false, dispatcher: (action) => dispatched.push(action.type) })
    await useRunStore.getState().run(created.id)
    vi.unstubAllGlobals()

    expect(fetchMock).toHaveBeenCalledWith(`/api/workflows/${created.id}/run?apply=0`, expect.anything())
    expect(dispatched).toEqual(["refresh"])
    const reports = await handle.db.select().from(t.reports).where(eq(t.reports.workflowId, created.id))
    expect(reports).toHaveLength(1)
  })
})

describe("6. consistent completed workflow counts", () => {
  it("states the completed count next to the run count", () => {
    expect(workflowCaption("Last 7 days", { runs: 10, completed: 3, finished: 3, completionRate: 1 })).toBe("Last 7 days, 3 of 10 completed (100% of 3 finished)")
    expect(workflowCaption("Last 7 days", { runs: 4, completed: 3, finished: 4, completionRate: 0.75 })).toBe("Last 7 days, 3 of 4 completed")
    expect(workflowCaption("Last 7 days", { runs: 0, completed: 0, finished: 0, completionRate: null })).toBe("None started, last 7 days")
  })

  it("counts the same completed runs as Execution History filtered by Completed", async () => {
    const now = new Date()
    const metrics = await workflowMetrics(handle.db, overviewPeriod("7d", now), null)
    const completed = await listWorkflows(handle.db, { page: 1, pageSize: 100, filters: { status: ["completed"] }, sort: [] } as never, null)
    expect(metrics.completed).toBe(completed.total)
    expect(metrics.completed).toBeGreaterThan(0)
  })
})

describe("7. typographical errors", () => {
  it("keeps user-facing text in one (American) spelling", () => {
    const files = ["features/overview/revenue-pulse.tsx", "features/settings/appearance-page.tsx", "features/orders/order-sheet.tsx", "features/landing-3d/scenarios.ts", "lib/tools/ui.ts"]
    const text = files.map((file) => readFileSync(file, "utf8")).join("\n")
    for (const typo of ["Recognised revenue", "summarised", "analysing", "Colours for every", "centres pages", "with open, selected"]) expect(text).not.toContain(typo)
  })
})

describe("8. start fresh", () => {
  it("clears the previous run, its results and the retry request", () => {
    useRunStore.setState({
      workflow: { id: "wf_previous" } as WorkflowView,
      status: "completed",
      phase: "settled",
      live: { s1: { status: "completed", attempt: 1, maxAttempts: 1 } },
      feed: [{ at: 1, level: "info", message: "old" }],
      message: "Found 3 orders.",
      checks: [{ label: "Results", expected: "> 0", actual: "3", ok: true }],
      lastRequest: { command: "Show pending orders", simulateFailure: false },
      applied: [{ type: "refresh", resources: ["orders"] }],
    })
    useRunStore.getState().reset()
    const state = useRunStore.getState()
    expect(state).toMatchObject({ workflow: null, status: null, phase: "idle", live: {}, feed: [], message: null, checks: null, lastRequest: null, applied: [] })
  })

  it("is not undone by a load that was still in flight when the user started fresh", async () => {
    const created = await plan("Show pending orders")
    await run(created.id)
    const detail = await view(created.id)
    let release: () => void = () => {}
    http.getJson.mockImplementation(() => new Promise((resolve) => (release = () => resolve({ workflow: detail }))))
    const loading = useRunStore.getState().load(created.id)
    useRunStore.getState().reset()
    release()
    await loading
    expect(useRunStore.getState()).toMatchObject({ workflow: null, status: null, message: null, error: null })
  })

  it("is wired to reset the store and drop the run from the address", () => {
    const studio = readFileSync("features/intent/intent-studio.tsx", "utf8")
    const button = studio.slice(studio.indexOf("setDetachedFrom(context.id)"), studio.indexOf("Start fresh"))
    expect(button).toContain("reset()")
    expect(button).toContain('router.replace("/studio"')
  })
})

describe("9. stale pending approvals", () => {
  afterEach(() => vi.useRealTimers())

  it("closes an approval nobody decided in time, audits it and stops counting it as awaiting", async () => {
    const { id, confirmation } = await awaitingApproval()
    const later = new Date(confirmation.expiresAt.getTime() + 60_000)
    const before = await workflowMetrics(handle.db, overviewPeriod("7d", new Date()), manager.id)
    expect(before.awaitingApproval).toBeGreaterThan(0)

    expect(await expireStaleApprovals(handle.db, later)).toBeGreaterThanOrEqual(1)
    const [workflow] = await handle.db.select().from(t.workflows).where(eq(t.workflows.id, id))
    expect(workflow.status).toBe("failed")
    expect(workflow.error).toMatchObject({ kind: "precondition_failed", message: APPROVAL_EXPIRED_MESSAGE })
    const [stored] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.id, confirmation.id))
    expect(stored.status).toBe("expired")
    const actions = (await audit(id)).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(["confirmation.expired", "workflow.failed"]))
    const transition = (await audit(id)).filter((row) => row.action === "workflow.transition").at(-1)
    expect(transition?.params).toMatchObject({ from: "awaiting_approval", to: "failed", reason: "approval expired" })
    // A second sweep finds nothing.
    expect(await expireStaleApprovals(handle.db, later, { workflowId: id })).toBe(0)

    // Retry asks for approval again with a fresh window.
    await retryWorkflow(handle.db, manager, id)
    expect((await run(id)).status).toBe("awaiting_approval")
    const [again] = await handle.db.select().from(t.confirmations).where(and(eq(t.confirmations.workflowId, id), eq(t.confirmations.status, "pending")))
    expect(again.expiresAt.getTime()).toBeGreaterThan(Date.now())
  })

  it("does not leave the run waiting when a decision arrives after the window", async () => {
    const { id, confirmation } = await awaitingApproval()
    const late = new Date(confirmation.expiresAt.getTime() + 1_000)
    await expect(decideConfirmation(handle.db, manager, id, confirmation.id, "approved", late)).rejects.toMatchObject({ kind: "precondition_failed" })
    const [workflow] = await handle.db.select().from(t.workflows).where(eq(t.workflows.id, id))
    expect(workflow.status).toBe("failed")
    // Nothing was changed: the order is still pending.
    const number = ((await getWorkflowDetail(handle.db, id))!.steps[0]!.input as { order: string }).order
    const [order] = await handle.db.select().from(t.orders).where(eq(t.orders.number, number))
    expect(order.status).toBe("pending")
  })

  it("is swept before runs are counted", async () => {
    const { confirmation } = await awaitingApproval()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(confirmation.expiresAt.getTime() + 60_000))
    const metrics = await workflowMetrics(handle.db, overviewPeriod("7d", new Date()), manager.id)
    expect(metrics.awaitingApproval).toBe(0)
  })
})

describe("10. LLM interpreter configuration", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("explains a provider that is selected but has no key, instead of falling back silently", async () => {
    vi.stubEnv("AI_PROVIDER", "anthropic")
    vi.stubEnv("ANTHROPIC_API_KEY", "")
    expect(modelSetupProblem()).toBe("AI_PROVIDER is anthropic but ANTHROPIC_API_KEY is not set; used the rule interpreter.")
    const result = await interpret("Show pending orders")
    expect(result.interpreter).toBe("rules")
    expect(result.fallbackReason).toBe("AI_PROVIDER is anthropic but ANTHROPIC_API_KEY is not set; used the rule interpreter.")
  })

  it("names every missing variable for each provider, and never a value", () => {
    vi.stubEnv("AI_PROVIDER", "openai-compatible")
    vi.stubEnv("AI_BASE_URL", "")
    vi.stubEnv("AI_MODEL", "")
    expect(modelSetupProblem()).toMatch(/AI_BASE_URL and AI_MODEL are not set/)
    vi.stubEnv("AI_PROVIDER", "groq")
    vi.stubEnv("GROQ_API_KEY", "")
    expect(modelSetupProblem()).toMatch(/GROQ_API_KEY is not set/)
    vi.stubEnv("AI_PROVIDER", "neon")
    expect(modelSetupProblem()).toMatch(/"neon" is not supported/)
    vi.stubEnv("AI_PROVIDER", "openai")
    vi.stubEnv("OPENAI_API_KEY", "sk-test-not-a-real-key")
    expect(modelSetupProblem()).toBeNull()
  })

  it("keeps the deterministic mode quiet when no provider is asked for", async () => {
    vi.stubEnv("AI_PROVIDER", "none")
    expect(modelSetupProblem()).toBeNull()
    expect((await interpret("Show pending orders")).fallbackReason).toBeNull()
  })

  it("says why a configured model call failed and allows more than 20 s by default", () => {
    vi.stubEnv("AI_TIMEOUT_MS", "")
    expect(modelTimeoutMs()).toBe(35_000)
    expect(describeModelFailure(Object.assign(new Error("t"), { name: "TimeoutError" }))).toMatch(/did not answer within 35 s \(AI_TIMEOUT_MS\)/)
    expect(describeModelFailure(Object.assign(new Error("x"), { name: "AI_APICallError", statusCode: 401 }))).toMatch(/rejected the API key/)
    expect(describeModelFailure(Object.assign(new Error("x"), { name: "AI_APICallError", statusCode: 404 }))).toMatch(/AI_MODEL/)
    expect(describeModelFailure(Object.assign(new Error("x"), { name: "AI_NoObjectGeneratedError" }))).toMatch(/did not match the intent schema/)
  })
})
