import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db/client"
import type { WorkflowStatus } from "@/lib/db/schema"
import type { Actor } from "@/lib/tools/types"

/**
 * The status flow a run moves through, as shown to the user and recorded in
 * the audit trail. "interpreting" is the request that turns the command into
 * an intent; it is never stored as a status because it ends before the
 * workflow row exists. "running" is shown as "executing".
 */
export type FlowStatus = WorkflowStatus | "interpreting"

/** Appends one `workflow.transition` audit entry: from → to, with optional detail (a question, an answer). */
export async function auditTransition(db: Database, actor: Pick<Actor, "id" | "role">, workflowId: string, from: FlowStatus, to: FlowStatus, detail?: Record<string, unknown>) {
  await writeAudit(db, {
    actor,
    source: "intent",
    workflowId,
    action: "workflow.transition",
    status: to === "failed" || to === "denied" ? "failure" : to === "needs_clarification" || to === "awaiting_approval" ? "pending" : "success",
    permissionDecision: "not_required",
    params: { from: from === "running" ? "executing" : from, to: to === "running" ? "executing" : to, ...detail },
  })
}
