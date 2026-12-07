import { BanIcon, CheckCircle2Icon, CircleDashedIcon, CircleSlashIcon, HandIcon, Loader2Icon, RotateCcwIcon, RotateCwIcon, ScanSearchIcon, ShieldCheckIcon, XCircleIcon, type LucideIcon } from "lucide-react"

import type { Tone } from "@/kit/ui-patterns/status-badge"
import type { StepStatus, WorkflowStatus } from "@/lib/db/schema"

export interface StatusVisual {
  label: string
  tone: Tone
  icon: LucideIcon
  spin?: boolean
}

export const STEP_STATUS: Record<StepStatus, StatusVisual> = {
  pending: { label: "Pending", tone: "muted", icon: CircleDashedIcon },
  validating: { label: "Validating", tone: "info", icon: ShieldCheckIcon },
  running: { label: "Executing", tone: "info", icon: Loader2Icon, spin: true },
  verifying: { label: "Verifying", tone: "info", icon: ScanSearchIcon, spin: false },
  completed: { label: "Completed", tone: "success", icon: CheckCircle2Icon },
  failed: { label: "Failed", tone: "danger", icon: XCircleIcon },
  retrying: { label: "Retrying", tone: "warning", icon: RotateCwIcon, spin: true },
  skipped: { label: "Skipped", tone: "muted", icon: CircleSlashIcon },
  awaiting_approval: { label: "Awaiting approval", tone: "warning", icon: HandIcon },
  cancelled: { label: "Cancelled", tone: "muted", icon: BanIcon },
  rolled_back: { label: "Rolled back", tone: "neutral", icon: RotateCcwIcon },
}

export const WORKFLOW_STATUS: Record<WorkflowStatus, StatusVisual> = {
  needs_clarification: { label: "Needs clarification", tone: "warning", icon: HandIcon },
  denied: { label: "Denied", tone: "danger", icon: BanIcon },
  planned: { label: "Planned", tone: "muted", icon: CircleDashedIcon },
  running: { label: "Executing", tone: "info", icon: Loader2Icon, spin: true },
  verifying: { label: "Verifying", tone: "info", icon: ScanSearchIcon },
  awaiting_approval: { label: "Awaiting approval", tone: "warning", icon: HandIcon },
  completed: { label: "Completed", tone: "success", icon: CheckCircle2Icon },
  failed: { label: "Failed", tone: "danger", icon: XCircleIcon },
  cancelled: { label: "Cancelled", tone: "muted", icon: BanIcon },
  rolled_back: { label: "Rolled back", tone: "neutral", icon: RotateCcwIcon },
}

export const RISK_TONE: Record<string, Tone> = { low: "success", medium: "warning", high: "danger" }

export const SUGGESTED_OBJECTIVES = [
  "Find all failed transactions from the last seven days.",
  "Compare the three highest-selling products.",
  "Identify products with low inventory and create restocking tasks.",
  "Find customers with unresolved support tickets.",
  "Generate a monthly sales report.",
  "Investigate failed orders and explain their causes.",
  "Show pending orders and export them as CSV.",
]
