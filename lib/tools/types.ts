import type { z } from "zod"

import type { AppAction } from "@/lib/app-actions/schema"
import type { Permission } from "@/lib/auth/permissions"
import type { Database } from "@/lib/db/client"
import type { RiskLevel, RoleId } from "@/lib/db/schema"
import type { IntentModule } from "@/lib/intent/schema"
import type { RetryPolicy } from "@/lib/workflow/errors"

/** The signed-in user a tool runs as. Permissions are loaded from the database for every request. */
export interface Actor {
  id: string
  name: string
  email: string
  role: RoleId
  permissions: ReadonlySet<Permission>
}

export interface ToolContext {
  db: Database
  actor: Actor
  /** Present when the tool runs inside a workflow; absent for direct UI actions. */
  workflowId?: string
  stepId?: string
  /** Stable per step and input: write tools use it so a retry or resume never applies a change twice. */
  idempotencyKey: string
  now: Date
  signal: AbortSignal
  log: (message: string, data?: unknown) => void
}

export interface PreconditionResult {
  ok: boolean
  /** Why it failed, shown to the user. */
  reason?: string
  /** "not_found" and "precondition_failed" are permanent; nothing is retried. */
  kind?: "precondition_failed" | "not_found" | "missing_information"
}

export interface VerificationResult {
  ok: boolean
  /** The field compared, e.g. "status" (postconditions). */
  field?: string
  /** What the engine expected to find after the action. */
  expected: unknown
  /** What it actually found when it re-read the database. */
  actual: unknown
  message: string
}

/**
 * What a write promises about the state it leaves behind, checked by re-reading
 * through a registered read tool (never by trusting the write's own output).
 */
export interface Postcondition {
  /** A registered read tool and its input. The engine runs it, permission-checked, after the write. */
  read: { tool: string; input: Record<string, unknown> }
  /** The field the user sees, e.g. "status". */
  field: string
  expected: string
  /** Extracts the value found from the read tool's output. */
  actual: (readOutput: unknown) => string
}

/** What a tool returns on success, besides its typed output. */
export interface ToolEffects {
  /** Typed application actions for the client to apply (navigation, filters, selection). */
  actions?: AppAction[]
  /** For the audit trail on write tools. */
  previousState?: unknown
  newState?: unknown
  /** One-line human summary shown in the workflow node and history. */
  summary: string
}

export interface ToolDefinition<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string
  title: string
  description: string
  module: IntentModule | "navigation"
  inputSchema: I
  outputSchema: O
  permissions: Permission[]
  /** Extra permissions that depend on the input, e.g. the page a navigation opens. */
  inputPermissions?: (input: z.infer<I>) => Permission[]
  risk: RiskLevel
  /** Raises the risk for particular inputs, e.g. cancelling an order. */
  inputRisk?: (input: z.infer<I>) => RiskLevel
  /** Writes change business data: they get idempotency keys, verification and optional compensation. */
  kind: "read" | "write" | "ui"
  /** Explicit user confirmation before the step runs. A function decides per input. */
  requiresConfirmation: boolean | ((input: z.infer<I>) => boolean)
  /** Describes what will happen, shown in the approval card. */
  confirmationSummary?: (input: z.infer<I>, ctx: ToolContext) => Promise<{ summary: string; details?: unknown }>
  retry: RetryPolicy
  timeoutMs: number
  /** What the planner expects this step to produce, shown before execution. */
  expectedResult: (input: z.infer<I>) => string
  preconditions?: (input: z.infer<I>, ctx: ToolContext) => Promise<PreconditionResult>
  execute: (input: z.infer<I>, ctx: ToolContext) => Promise<{ output: z.infer<O>; effects: ToolEffects }>
  /** A plain-language objective this tool serves, offered as a suggestion when a request is not supported. */
  example?: string
  /** Read tools: checks the result against the requested filters (counts, ranges). */
  verify?: (input: z.infer<I>, output: z.infer<O>, ctx: ToolContext) => Promise<VerificationResult>
  /** Write tools: the state the write promises, re-read through a read tool. Null when there is nothing to check. */
  postcondition?: (input: z.infer<I>, output: z.infer<O>) => Postcondition | null
  /** Undoes a completed write when a later step fails, or on an explicit rollback. */
  compensate?: (input: z.infer<I>, output: z.infer<O>, ctx: ToolContext) => Promise<{ summary: string; restored?: unknown }>
}

/** Erased form used by the registry and the engine. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = ToolDefinition<any, any>

export function defineTool<I extends z.ZodType, O extends z.ZodType>(definition: ToolDefinition<I, O>): ToolDefinition<I, O> {
  return definition
}

/** Every permission a step with this input needs. */
export function requiredPermissions(tool: AnyTool, input: unknown): Permission[] {
  return [...new Set([...tool.permissions, ...(tool.inputPermissions?.(input) ?? [])])]
}

export function riskFor(tool: AnyTool, input: unknown): RiskLevel {
  return tool.inputRisk?.(input) ?? tool.risk
}

export function needsConfirmation(tool: AnyTool, input: unknown): boolean {
  return typeof tool.requiresConfirmation === "function" ? tool.requiresConfirmation(input) : tool.requiresConfirmation
}
