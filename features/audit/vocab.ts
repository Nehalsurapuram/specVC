import type { StatusMeta } from "@/features/modules/vocab"
import { AUDIT_SOURCES, AUDIT_STATUSES } from "@/lib/domain/vocab"

type Vocab<T extends readonly string[]> = Record<T[number], StatusMeta>

export const AUDIT_STATUS: Vocab<typeof AUDIT_STATUSES> = {
  success: { label: "Success", tone: "success" },
  failure: { label: "Failure", tone: "danger" },
  denied: { label: "Denied", tone: "danger" },
  pending: { label: "Pending", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "muted" },
}

export const AUDIT_SOURCE: Vocab<typeof AUDIT_SOURCES> = {
  intent: { label: "Intent", tone: "info" },
  ui: { label: "UI", tone: "neutral" },
  system: { label: "System", tone: "muted" },
}

/**
 * Actions the server writes (lib/audit callers). There is no endpoint that
 * lists the distinct actions in the table, so the filter offers this fixed
 * list; an action in the address that is not here is still shown and kept.
 */
export const KNOWN_ACTIONS = [
  "workflow.planned",
  "workflow.started",
  "workflow.completed",
  "workflow.failed",
  "workflow.cancelled",
  "workflow.rolled_back",
  "workflow.retry_requested",
  "workflow.clarification_requested",
  "workflow.clarification_answered",
  "workflow.transition",
  "workflow.verified",
  "workflow.verification_failed",
  "step.verified",
  "step.verification_failed",
  "entity.lookup",
  "intent.rejected",
  "permission.denied",
  "confirmation.requested",
  "confirmation.approved",
  "confirmation.rejected",
  "confirmation.expired",
  "tool.executed",
  "tool.retry",
  "tool.failed",
  "tool.denied",
  "record.updated",
  "record.rolled_back",
  "record.rollback_failed",
  "user.updated",
  "data.exported",
  "auth.sign_in",
] as const

export { AUDIT_SOURCES, AUDIT_STATUSES }
