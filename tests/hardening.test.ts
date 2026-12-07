import { eq } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { AppActionSchema } from "@/lib/app-actions/schema"
import { loadActor } from "@/lib/auth/actor"
import { hitRateLimit } from "@/lib/auth/rate-limit"
import { safeNext } from "@/lib/auth/safe-next"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { createTestDatabase } from "@/lib/db/testing"
import type { InterpretResult } from "@/lib/intent/interpret"
import { interpretWithRules } from "@/lib/intent/rules"
import { EMPTY_FILTERS } from "@/lib/intent/schema"
import { exportCSV } from "@/lib/tools/reports"
import type { Actor } from "@/lib/tools/types"
import { createWorkflow } from "@/lib/workflow/create"
import { decideConfirmation, retryWorkflow, runWorkflow } from "@/lib/workflow/engine"

/** Regression tests for defects found in the security review of this branch. */

let handle: DatabaseHandle
let manager: Actor
const fast = { sleep: async () => {}, random: () => 0.5 }
const run = (actor: Actor, id: string) => runWorkflow(handle.db, actor, id, () => {}, new AbortController().signal, fast)

beforeAll(async () => {
  handle = await createTestDatabase()
  manager = (await loadActor(handle.db, "usr_manager"))!
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

describe("sign-in redirect", () => {
  it("follows same-site paths only", () => {
    expect(safeNext("/orders?status=pending")).toBe("/orders?status=pending")
    expect(safeNext("/studio?prompt=Show%20pending%20orders#run")).toBe("/studio?prompt=Show%20pending%20orders#run")
    for (const hostile of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example", "javascript:alert(1)", "evil.example", "", undefined, null]) {
      expect(safeNext(hostile as string | undefined)).toBe("/overview")
    }
  })
})

describe("approval gate", () => {
  it("asks for approval when a referenced input turns a step destructive", async () => {
    const [order] = await handle.db.select().from(t.orders).where(eq(t.orders.status, "pending")).limit(1)
    // A model plan in which the new status comes from an earlier step, so it is unknown at plan time.
    const intent = { ...interpretWithRules("x"), objective: "Move the order", module: "orders" as const, operation: "update" as const, filters: EMPTY_FILTERS, entities: [{ type: "order" as const, reference: order.number }], targetStatus: null, needsClarification: false, clarificationQuestion: null }
    const interpreted: InterpretResult = {
      command: `Move order ${order.number} along`,
      intent,
      proposedPlan: [
        { id: "s1", tool: "searchOrders", inputJson: JSON.stringify({ status: ["cancelled"] }), dependsOn: [], reason: "" },
        { id: "s2", tool: "updateOrderStatus", inputJson: JSON.stringify({ order: order.number, status: { $ref: "s1.params.status" } }), dependsOn: ["s1"], reason: "" },
      ],
      interpreter: "llm:test",
      fallbackReason: null,
      injection: null,
    }
    const created = await createWorkflow(handle.db, manager, interpreted, { simulateFailure: false, now: new Date() })
    expect(created.status).toBe("planned")
    expect(await run(manager, created.id)).toBe("awaiting_approval")
    const [unchanged] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
    expect(unchanged.status).toBe("pending")
    const [step] = await handle.db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, created.id)).then((rows) => rows.filter((row) => row.tool === "updateOrderStatus"))
    expect(step.requiresConfirmation).toBe(true)
    expect(step.riskLevel).toBe("high")
  })

  it("asks again after a retry instead of reusing the earlier approval", async () => {
    const [order] = await handle.db.select().from(t.orders).where(eq(t.orders.status, "pending")).limit(1)
    const command = `Cancel order ${order.number}`
    const created = await createWorkflow(handle.db, manager, { command, intent: interpretWithRules(command), proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null }, { simulateFailure: false, now: new Date() })
    expect(await run(manager, created.id)).toBe("awaiting_approval")
    const [confirmation] = await handle.db.select().from(t.confirmations).where(eq(t.confirmations.workflowId, created.id))
    await decideConfirmation(handle.db, manager, created.id, confirmation.id, "approved")
    // The world moves between approval and execution: the order is delivered, so cancelling fails.
    await handle.db.update(t.orders).set({ status: "delivered" }).where(eq(t.orders.id, order.id))
    expect(await run(manager, created.id)).toBe("failed")
    await handle.db.update(t.orders).set({ status: "pending" }).where(eq(t.orders.id, order.id))
    await retryWorkflow(handle.db, manager, created.id)
    expect(await run(manager, created.id)).toBe("awaiting_approval")
    const [still] = await handle.db.select().from(t.orders).where(eq(t.orders.id, order.id))
    expect(still.status).toBe("pending")
  })
})

describe("exports", () => {
  it("keeps the download when a filter contains a space", async () => {
    const [customer] = await handle.db.select().from(t.customers).limit(1)
    const term = customer.name.split(" ")[0] + " " + (customer.name.split(" ")[1] ?? "")
    const ctx = { db: handle.db, actor: manager, workflowId: "wf_test", stepId: "st_test", idempotencyKey: "k", now: new Date(), signal: new AbortController().signal, log: () => {} }
    const input = exportCSV.inputSchema.parse({ resource: "customers", params: { q: term.trim() } })
    const { effects } = await exportCSV.execute(input, ctx)
    const action = effects.actions?.[0]
    expect(action).toBeDefined()
    expect(AppActionSchema.safeParse(action).success).toBe(true)
  })

  it("accepts id lists as long as the tools allow", async () => {
    const ids = (await handle.db.select({ id: t.customers.id }).from(t.customers).limit(120)).map((row) => row.id)
    const ctx = { db: handle.db, actor: manager, workflowId: "wf_test", stepId: "st_test", idempotencyKey: "k", now: new Date(), signal: new AbortController().signal, log: () => {} }
    const input = exportCSV.inputSchema.parse({ resource: "customers", ids })
    const { output } = await exportCSV.execute(input, ctx)
    expect(output.rowCount).toBe(ids.length)
  })
})

describe("sign-in throttling", () => {
  it("limits an account even when the client rotates its forwarded address", () => {
    const account = `account:victim-${Date.now()}@example.com`
    const results = Array.from({ length: 25 }, () => hitRateLimit(account, 20, 60_000))
    expect(results.filter(Boolean)).toHaveLength(5)
  })
})
