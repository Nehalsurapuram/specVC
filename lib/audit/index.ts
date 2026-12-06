import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { redact } from "@/lib/security/redact"
import type { Actor } from "@/lib/tools/types"

type AuditInsert = typeof t.auditLogs.$inferInsert

export interface AuditEntry {
  actor?: Pick<Actor, "id" | "role"> | null
  source: "intent" | "ui" | "system"
  action: string
  status: "success" | "failure" | "denied" | "pending" | "cancelled"
  permissionDecision: "allowed" | "denied" | "not_required"
  workflowId?: string | null
  stepId?: string | null
  tool?: string | null
  command?: string | null
  intent?: unknown
  params?: unknown
  confirmationStatus?: "not_required" | "pending" | "approved" | "rejected" | "expired"
  previousState?: unknown
  newState?: unknown
  error?: unknown
  recoveryAttempts?: number
  durationMs?: number | null
}

/**
 * Appends one row to the audit trail. Parameters and states are redacted.
 * The table is append-only (database trigger); there is no update or delete path.
 */
export async function writeAudit(db: Database, entry: AuditEntry): Promise<void> {
  const row: AuditInsert = {
    userId: entry.actor?.id ?? null,
    userRole: entry.actor?.role ?? null,
    source: entry.source,
    action: entry.action,
    status: entry.status,
    permissionDecision: entry.permissionDecision,
    workflowId: entry.workflowId ?? null,
    stepId: entry.stepId ?? null,
    tool: entry.tool ?? null,
    command: entry.command ?? null,
    intent: entry.intent ?? null,
    params: entry.params === undefined ? null : redact(entry.params),
    confirmationStatus: entry.confirmationStatus ?? "not_required",
    previousState: entry.previousState === undefined ? null : redact(entry.previousState),
    newState: entry.newState === undefined ? null : redact(entry.newState),
    error: entry.error ?? null,
    recoveryAttempts: entry.recoveryAttempts ?? 0,
    durationMs: entry.durationMs ?? null,
  }
  await db.insert(t.auditLogs).values(row)
}
