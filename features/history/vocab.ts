import type { MetaMap, StatusMeta } from "@/features/modules/vocab"
import { WORKFLOW_STATUS } from "@/features/intent/status"
import { CONFIRMATION_STATUSES, LOG_LEVELS, PERMISSION_DECISIONS, RISK_LEVELS, WORKFLOW_STATUSES } from "@/lib/domain/vocab"

/** Labels and tones for workflow-run vocabularies, shared by History and Audit. */

type Vocab<T extends readonly string[]> = Record<T[number], StatusMeta>

export const RUN_STATUS: MetaMap = Object.fromEntries(WORKFLOW_STATUSES.map((status) => [status, { label: WORKFLOW_STATUS[status].label, tone: WORKFLOW_STATUS[status].tone }]))

export const PERMISSION_DECISION: Vocab<typeof PERMISSION_DECISIONS> = {
  allowed: { label: "Allowed", tone: "success" },
  denied: { label: "Denied", tone: "danger" },
  not_required: { label: "Not required", tone: "muted" },
}

export const CONFIRMATION_STATUS: Vocab<typeof CONFIRMATION_STATUSES> = {
  not_required: { label: "Not required", tone: "muted" },
  pending: { label: "Pending", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  expired: { label: "Expired", tone: "muted" },
}

export const RISK_LEVEL: Vocab<typeof RISK_LEVELS> = {
  low: { label: "Low risk", tone: "success" },
  medium: { label: "Medium risk", tone: "warning" },
  high: { label: "High risk", tone: "danger" },
}

export const LOG_LEVEL: Vocab<typeof LOG_LEVELS> = {
  info: { label: "Info", tone: "muted" },
  warn: { label: "Warn", tone: "warning" },
  error: { label: "Error", tone: "danger" },
}

export { WORKFLOW_STATUSES }
