import { and, eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { loadActor } from "@/lib/auth/actor"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { createTestDatabase } from "@/lib/db/testing"
import type { InterpretResult } from "@/lib/intent/interpret"
import { interpretWithRules } from "@/lib/intent/rules"
import type { Actor } from "@/lib/tools/types"
import { createWorkflow } from "@/lib/workflow/create"
import { cancelWorkflow, decideConfirmation, retryWorkflow, rollbackWorkflow, runWorkflow, type EngineOptions } from "@/lib/workflow/engine"

/**
 * Two requests racing on the same workflow: double clicks, two tabs, a retry
 * while a rollback is in flight. Exactly one must win, and no change may be
 * applied or undone twice.
 */

let handle: DatabaseHandle
let admin: Actor
let manager: Actor
let viewer: Actor
const fast: EngineOptions = { sleep: async () => {}, random: () => 0.5 }

function interpreted(command: string): InterpretResult {
  return { command, intent: interpretWithRules(command), proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null }
}

const plan = (actor: Actor, command: string) => createWorkflow(handle.db, actor, interpreted(command), { simulateFailure: false, now: new Date() })
const run = (actor: Actor, id: string) => runWorkflow(handle.db, actor, id, () => {}, new AbortController().signal, fast)
const workflowRow = async (id: string) => (await handle.db.select().from(t.workflows).where(eq(t.workflows.id, id)))[0]
const fulfilled = (results: PromiseSettledResult<unknown>[]) => results.filter((result) => result.status === "fulfilled").length

/** A pending order and a manager workflow that wants to cancel it, paused for approval. */
async function awaitingCancel(actor: Actor) {
  const [order] = await handle.db.select().from(t.orders).where(eq(t.orders.status, "pending")).limit(1)
  const created = await plan(actor, `Cancel order ${order.number}`)
  expect(await run(actor, created.id)).toBe("awaiting_approval")
  const [confirmation] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.workflowId, created.id))
  return { order, workflowId: created.id, confirmationId: confirmation.id }
}

beforeAll(async () => {
  handle = await createTestDatabase()
  admin = (await loadActor(handle.db, "usr_admin"))!
  manager = (await loadActor(handle.db, "usr_manager"))!
  viewer = (await loadActor(handle.db, "usr_viewer"))!
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

describe("concurrent requests on one workflow", () => {
  it("runs a workflow once when two run requests arrive together", async () => {
    const created = await plan(manager, "Find all failed transactions from the last seven days.")
    const results = await Promise.allSettled([run(manager, created.id), run(manager, created.id)])
    expect(fulfilled(results)).toBe(1)
    const steps = await handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, created.id))
    expect(steps.every((step) => step.attempts === 1)).toBe(true)
  })

  it("accepts one decision when approve is double-clicked", async () => {
    const { workflowId, confirmationId } = await awaitingCancel(manager)
    const results = await Promise.allSettled([decideConfirmation(handle.db, manager, workflowId, confirmationId, "approved"), decideConfirmation(handle.db, manager, workflowId, confirmationId, "approved")])
    expect(fulfilled(results)).toBe(1)
    const audits = await handle.db.select().from(t.auditLogs).where(and(eq(t.auditLogs.workflowId, workflowId), eq(t.auditLogs.action, "confirmation.approved")))
    expect(audits).toHaveLength(1)
  })

  it("accepts exactly one of approve and reject sent together", async () => {
    const { order, workflowId, confirmationId } = await awaitingCancel(manager)
    const results = await Promise.allSettled([decideConfirmation(handle.db, manager, workflowId, confirmationId, "approved"), decideConfirmation(handle.db, manager, workflowId, confirmationId, "rejected")])
    expect(fulfilled(results)).toBe(1)
    const workflow = await workflowRow(workflowId)
    const [confirmation] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.id, confirmationId))
    // The workflow state follows whichever decision was recorded.
    expect(workflow.status).toBe(confirmation.status === "approved" ? "planned" : "cancelled")
    const [unchanged] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
    expect(unchanged.status).toBe("pending")
  })

  it("never revives a workflow that was cancelled while it was being approved", async () => {
    const { order, workflowId, confirmationId } = await awaitingCancel(manager)
    await Promise.allSettled([decideConfirmation(handle.db, manager, workflowId, confirmationId, "approved"), cancelWorkflow(handle.db, manager, workflowId)])
    const workflow = await workflowRow(workflowId)
    const steps = await handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, workflowId))
    if (workflow.status === "planned") {
      // Approval won: the step must be runnable, not left cancelled.
      expect(steps.some((step) => step.status === "cancelled")).toBe(false)
    } else {
      expect(workflow.status).toBe("cancelled")
      await expect(run(manager, workflowId)).rejects.toMatchObject({ kind: "conflict" })
      const [unchanged] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
      expect(unchanged.status).toBe("pending")
    }
  })

  it("applies an approved write once even if two runs race after approval", async () => {
    const { order, workflowId, confirmationId } = await awaitingCancel(manager)
    await decideConfirmation(handle.db, manager, workflowId, confirmationId, "approved")
    const results = await Promise.allSettled([run(manager, workflowId), run(manager, workflowId)])
    expect(fulfilled(results)).toBe(1)
    const [changed] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
    expect(changed.status).toBe("cancelled")
    const executed = await handle.db.select().from(t.auditLogs).where(and(eq(t.auditLogs.workflowId, workflowId), eq(t.auditLogs.action, "record.updated"), eq(t.auditLogs.tool, "updateOrderStatus")))
    expect(executed).toHaveLength(1)
  })

  it("undoes a change once when rollback is requested twice at the same time", async () => {
    const { order, workflowId, confirmationId } = await awaitingCancel(admin)
    await decideConfirmation(handle.db, admin, workflowId, confirmationId, "approved")
    expect(await run(admin, workflowId)).toBe("completed")
    const results = await Promise.allSettled([rollbackWorkflow(handle.db, admin, workflowId), rollbackWorkflow(handle.db, admin, workflowId)])
    expect(fulfilled(results)).toBe(1)
    const undone = await handle.db.select().from(t.auditLogs).where(and(eq(t.auditLogs.workflowId, workflowId), eq(t.auditLogs.action, "record.rolled_back")))
    expect(undone).toHaveLength(1)
    const [restored] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
    expect(restored.status).toBe("pending")
  })

  it("does not reopen a failed workflow that is being rolled back", async () => {
    // A failed run with a completed, compensable write: restock tasks created, then a later step fails.
    const created = await plan(admin, "Identify products with low inventory and create restocking tasks.")
    const first = await run(admin, created.id)
    if (first !== "awaiting_approval") return // every low-stock product already has a task
    const [confirmation] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.workflowId, created.id))
    await decideConfirmation(handle.db, admin, created.id, confirmation.id, "approved")
    expect(await run(admin, created.id)).toBe("completed")
    // Simulate the failure state directly: the last step failed after the write completed.
    const steps = await handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, created.id))
    const last = steps.sort((a, b) => b.position - a.position)[0]
    await handle.db.update(t.workflowSteps).set({ status: "failed" }).where(eq(t.workflowSteps.id, last.id))
    await handle.db.update(t.workflows).set({ status: "failed" }).where(eq(t.workflows.id, created.id))

    const results = await Promise.allSettled([rollbackWorkflow(handle.db, admin, created.id), retryWorkflow(handle.db, admin, created.id)])
    expect(fulfilled(results)).toBe(1)
    const workflow = await workflowRow(created.id)
    const after = await handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, created.id))
    if (workflow.status === "rolled_back") {
      // A retry must not have reset steps on a rolled-back workflow.
      expect(after.some((step) => step.status === "pending")).toBe(false)
    } else {
      expect(workflow.status).toBe("planned")
      expect(after.some((step) => step.status === "rolled_back")).toBe(false)
    }
  })
})

describe("many users at once", () => {
  it("runs workflows from every role in parallel without crossing them", async () => {
    const jobs = [
      [viewer, "Find all failed transactions from the last seven days."],
      [viewer, "Compare the three highest-selling products."],
      [manager, "Find customers with unresolved support tickets."],
      [manager, "Show pending orders and export them as CSV."],
      [admin, "Investigate failed orders and explain their causes."],
      [admin, "Generate a monthly sales report."],
      [viewer, "Find customers with unresolved support tickets."],
      [manager, "Investigate failed orders and explain their causes."],
    ] as const
    const created = await Promise.all(jobs.map(([actor, command]) => plan(actor, command)))
    const statuses = await Promise.all(created.map((workflow, index) => run(jobs[index][0], workflow.id)))
    expect(statuses).toEqual(jobs.map(() => "completed"))
    for (const [index, workflow] of created.entries()) {
      expect((await workflowRow(workflow.id)).userId).toBe(jobs[index][0].id)
    }
    // Owners only: another user's workflow is invisible to them.
    await expect(rollbackWorkflow(handle.db, viewer, created[4].id)).rejects.toMatchObject({ kind: "not_found" })
  })
})
