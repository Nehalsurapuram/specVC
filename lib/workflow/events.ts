import type { AppAction } from "@/lib/app-actions/schema"
import type { StepStatus, WorkflowStatus } from "@/lib/db/schema"

import type { SerializedError } from "./errors"

/**
 * Progress events streamed from the engine to the Studio (server-sent events)
 * and mirrored into execution_logs. Shared by server and client.
 */
export type WorkflowEvent =
  | { type: "workflow"; workflowId: string; status: WorkflowStatus; message?: string }
  | {
      type: "step"
      workflowId: string
      stepKey: string
      status: StepStatus
      attempt: number
      maxAttempts: number
      summary?: string
      error?: SerializedError
      verification?: { ok: boolean; message: string } | null
      durationMs?: number | null
      nextRetryMs?: number
    }
  | { type: "log"; workflowId: string; stepKey?: string; level: "info" | "warn" | "error"; message: string }
  | { type: "action"; workflowId: string; stepKey: string; action: AppAction }
  | {
      type: "confirmation"
      workflowId: string
      stepKey: string
      confirmationId: string
      riskLevel: string
      summary: string
      details: unknown
      expiresAt: string
    }
  | { type: "done"; workflowId: string; status: WorkflowStatus; summary: string }

export type WorkflowEventType = WorkflowEvent["type"]

/** Terminal workflow states: nothing more will happen without user action. */
export const FINAL_STATUSES: ReadonlySet<WorkflowStatus> = new Set(["needs_clarification", "denied", "completed", "failed", "cancelled", "rolled_back", "awaiting_approval"])
