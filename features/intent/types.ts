import type { AppAction } from "@/lib/app-actions/schema"
import type { StepStatus, WorkflowStatus } from "@/lib/db/schema"
import type { Intent } from "@/lib/intent/schema"
import type { SerializedError } from "@/lib/workflow/errors"
import type { Plan } from "@/lib/workflow/types"

/** JSON shapes of GET /api/workflows/:id, as the browser receives them. */

export interface StepView {
  id: string
  stepKey: string
  position: number
  tool: string
  title: string
  input: Record<string, unknown>
  dependsOn: string[]
  status: StepStatus
  riskLevel: "low" | "medium" | "high"
  requiredPermissions: string[]
  permissionDecision: "allowed" | "denied" | "not_required"
  requiresConfirmation: boolean
  expectedResult: string
  attempts: number
  maxAttempts: number
  output: (Record<string, unknown> & { _summary?: string }) | null
  verification: { ok: boolean; message: string; expected?: unknown; actual?: unknown } | null
  error: (SerializedError & { stepKey?: string }) | null
  startedAt: string | null
  completedAt: string | null
  durationMs: number | null
}

export interface LogView {
  id: number
  stepId: string | null
  level: "info" | "warn" | "error"
  event: string
  message: string
  createdAt: string
}

export interface ConfirmationView {
  id: string
  stepId: string
  status: "pending" | "approved" | "rejected" | "expired" | "not_required"
  riskLevel: string
  summary: string
  details: { input?: unknown; preview?: unknown } | null
  requestedBy: string
  decidedBy: string | null
  requestedAt: string
  decidedAt: string | null
  expiresAt: string
}

export interface WorkflowView {
  id: string
  userId: string
  userName: string
  userRole: string
  command: string
  objective: string
  status: WorkflowStatus
  riskLevel: "low" | "medium" | "high"
  intent: Intent & { injection?: string[] | null; fallbackReason?: string | null; planIssues?: string[]; discardedProposal?: string[] | null; followUp?: { fromWorkflowId: string; resolvedCommand: string; note: string } | null }
  plan: Plan
  interpreter: string
  simulateFailure: boolean
  cancelRequested: boolean
  actions: AppAction[]
  result: { summary?: string } | null
  error: (SerializedError & { stepKey?: string; rolledBack?: string[] }) | null
  startedAt: string | null
  completedAt: string | null
  durationMs: number | null
  createdAt: string
  steps: StepView[]
  logs: LogView[]
  confirmations: ConfirmationView[]
}
