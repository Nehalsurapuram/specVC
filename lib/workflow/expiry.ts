import { and, eq, lt } from "drizzle-orm"

import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { Actor } from "@/lib/tools/types"

import { auditTransition } from "./transitions"

export const APPROVAL_EXPIRED_MESSAGE = "The approval expired before anyone decided, so nothing was changed. Retry the run to ask for approval again."

/**
 * Closes approvals nobody decided in time. Without this an expired approval
 * stayed "pending" and its workflow stayed "awaiting approval" for ever: the
 * Studio kept offering buttons that could only fail, and the Overview counted
 * the run as waiting. Each expired approval is marked expired, its workflow
 * fails with a precondition error (Retry asks for approval again) and both
 * are audited. Conditional updates make concurrent sweeps safe. Called before
 * workflows are read or counted, and when a decision arrives too late.
 */
export async function expireStaleApprovals(db: Database, now = new Date(), scope: { userId?: string | null; workflowId?: string } = {}): Promise<number> {
  const stale = await db
    .select({ id: t.confirmations.id, workflowId: t.confirmations.workflowId, stepId: t.confirmations.stepId, userId: t.workflows.userId, roleId: t.users.roleId })
    .from(t.confirmations)
    .innerJoin(t.workflows, eq(t.workflows.id, t.confirmations.workflowId))
    .innerJoin(t.users, eq(t.users.id, t.workflows.userId))
    .where(
      and(
        eq(t.confirmations.status, "pending"),
        lt(t.confirmations.expiresAt, now),
        scope.userId ? eq(t.workflows.userId, scope.userId) : undefined,
        scope.workflowId ? eq(t.confirmations.workflowId, scope.workflowId) : undefined
      )
    )
    .limit(100)

  let expired = 0
  for (const entry of stale) {
    const [marked] = await db
      .update(t.confirmations)
      .set({ status: "expired", decidedAt: now })
      .where(and(eq(t.confirmations.id, entry.id), eq(t.confirmations.status, "pending")))
      .returning({ id: t.confirmations.id })
    if (!marked) continue
    expired++
    const owner = { id: entry.userId, role: entry.roleId as Actor["role"] }
    await writeAudit(db, { actor: null, source: "system", workflowId: entry.workflowId, stepId: entry.stepId, action: "confirmation.expired", status: "failure", permissionDecision: "not_required", confirmationStatus: "expired" })

    const error = { kind: "precondition_failed", message: APPROVAL_EXPIRED_MESSAGE, retryable: false }
    const [moved] = await db
      .update(t.workflows)
      .set({ status: "failed", error, result: { summary: APPROVAL_EXPIRED_MESSAGE }, completedAt: now, updatedAt: now })
      .where(and(eq(t.workflows.id, entry.workflowId), eq(t.workflows.status, "awaiting_approval")))
      .returning({ id: t.workflows.id })
    if (!moved) continue
    await db.update(t.workflowSteps).set({ status: "failed", error }).where(and(eq(t.workflowSteps.id, entry.stepId), eq(t.workflowSteps.status, "awaiting_approval")))
    await db.insert(t.executionLogs).values({ workflowId: entry.workflowId, stepId: entry.stepId, level: "warn", event: "confirmation.expired", message: APPROVAL_EXPIRED_MESSAGE })
    await writeAudit(db, { actor: owner, source: "system", workflowId: entry.workflowId, action: "workflow.failed", status: "failure", permissionDecision: "not_required", error })
    await auditTransition(db, owner, entry.workflowId, "awaiting_approval", "failed", { reason: "approval expired" })
  }
  return expired
}
