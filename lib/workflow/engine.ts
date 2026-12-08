import { createHash } from "node:crypto"

import { and, asc, eq, inArray, lt, or } from "drizzle-orm"

import { AppActionSchema, describeNavigation, type AppAction } from "@/lib/app-actions/schema"
import { writeAudit } from "@/lib/audit"
import { loadActor } from "@/lib/auth/actor"
import { logEvent } from "@/lib/observability/log"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { StepStatus, WorkflowStatus } from "@/lib/db/schema"
import { newId } from "@/lib/queries/common"
import type { Intent } from "@/lib/intent/schema"
import { readPostcondition } from "@/lib/tools/postcondition"
import { getTool } from "@/lib/tools/registry"
import { needsConfirmation, requiredPermissions, riskFor, type Actor, type AnyTool, type ToolContext, type VerificationResult } from "@/lib/tools/types"

import { runChecks } from "./checks"
import { backoffDelay, classifyError, WorkflowError, type SerializedError } from "./errors"
import type { WorkflowEvent } from "./events"
import { APPROVAL_EXPIRED_MESSAGE, expireStaleApprovals } from "./expiry"
import { auditTransition } from "./transitions"
import { resolveRefs } from "./types"

/**
 * The deterministic execution engine.
 *
 * - State lives in the database (workflows, workflow_steps, confirmations,
 *   execution_logs); a run can stop at an approval and resume later.
 * - Steps run when every dependency has completed; independent steps run in
 *   parallel. References to earlier outputs are resolved before validation.
 * - Every step: permission re-check, schema validation, confirmation (when
 *   required), preconditions, execution with a timeout, verification.
 * - Transient failures retry with bounded exponential backoff; permanent
 *   failures stop the run, skip dependants and compensate completed writes.
 * - Every transition is logged, streamed and audited.
 */

type StepRow = typeof t.workflowSteps.$inferSelect
type WorkflowRow = typeof t.workflows.$inferSelect
export type Emit = (event: WorkflowEvent) => void

export interface EngineOptions {
  /** Delay function, replaced in tests to skip backoff waits. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  random?: () => number
  now?: () => Date
  /** How long an approval stays valid. */
  confirmationTtlMs?: number
  /** False when the browser will not apply navigation and filters (the Studio toggle is off). Default true. */
  applyActions?: boolean
  /** A "running" workflow whose last update is older than this can be reclaimed (crashed process). */
  staleAfterMs?: number
}

const CONFIRMATION_TTL_MS = 30 * 60_000

/** Why a UI step was skipped: its only effect is navigation or filters, and the browser will not apply them. Null when the step still did something. */
export function unappliedReason(actions: AppAction[]): string | null {
  return actions.some((action) => action.type === "navigate" || action.type === "dashboard") && !actions.some((action) => action.type === "download") ? "auto_navigation_off" : null
}

/** The summary of a UI step whose actions the browser will not apply. */
export function unappliedSummary(actions: AppAction[], applied: string): string {
  const navigation = actions.find((action) => action.type === "navigate")
  if (navigation) return `Did not open ${describeNavigation(navigation)}: updating the app is turned off. Use the link to open it.`
  if (actions.some((action) => action.type === "dashboard")) return "Did not change the Overview: updating the app is turned off."
  return applied
}
const STALE_AFTER_MS = 2 * 60_000
/** Pause before the single re-read when a postcondition disagrees (read-after-write lag). */
const REREAD_DELAY_MS = 300

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new WorkflowError("cancelled", "Cancelled."))
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        reject(new WorkflowError("cancelled", "Cancelled."))
      },
      { once: true }
    )
  })
}

function hashInput(input: unknown): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 24)
}

function serialize(error: unknown): SerializedError {
  return classifyError(error).toJSON()
}

class Run {
  private outputs = new Map<string, unknown>()
  /** Writes that executed but were not confirmed by their postcondition: compensated if the run stops. */
  private unverifiedWrites = new Set<string>()
  private actions: AppAction[] = []
  private readonly started = Date.now()
  private readonly sleep: NonNullable<EngineOptions["sleep"]>
  private readonly random: () => number
  private readonly now: () => Date

  constructor(
    private readonly db: Database,
    private actor: Actor,
    private workflow: WorkflowRow,
    private steps: StepRow[],
    private readonly emit: Emit,
    private readonly signal: AbortSignal,
    private readonly options: EngineOptions
  ) {
    this.sleep = options.sleep ?? defaultSleep
    this.random = options.random ?? Math.random
    this.now = options.now ?? (() => new Date())
    for (const step of steps) if (step.status === "completed") this.outputs.set(step.stepKey, step.output)
    this.actions = Array.isArray(workflow.actions) ? (workflow.actions as AppAction[]) : []
  }

  // --- persistence helpers ---------------------------------------------------

  private async log(level: "info" | "warn" | "error", event: string, message: string, step?: StepRow, data?: unknown) {
    await this.db.insert(t.executionLogs).values({ workflowId: this.workflow.id, stepId: step?.id ?? null, level, event, message, data: data ?? null })
    this.emit({ type: "log", workflowId: this.workflow.id, stepKey: step?.stepKey, level, message })
  }

  private async setStep(step: StepRow, patch: Partial<typeof t.workflowSteps.$inferInsert>, extra: Partial<Extract<WorkflowEvent, { type: "step" }>> = {}) {
    const [updated] = await this.db.update(t.workflowSteps).set(patch).where(eq(t.workflowSteps.id, step.id)).returning()
    Object.assign(step, updated)
    await this.db.update(t.workflows).set({ updatedAt: this.now() }).where(eq(t.workflows.id, this.workflow.id))
    this.emit({
      type: "step",
      workflowId: this.workflow.id,
      stepKey: step.stepKey,
      status: step.status as StepStatus,
      attempt: step.attempts,
      maxAttempts: step.maxAttempts,
      durationMs: step.durationMs,
      ...extra,
    })
  }

  private async setWorkflow(status: WorkflowStatus, patch: Partial<typeof t.workflows.$inferInsert> = {}) {
    const from = this.workflow.status as WorkflowStatus
    const [updated] = await this.db
      .update(t.workflows)
      .set({ status, updatedAt: this.now(), ...patch })
      .where(eq(t.workflows.id, this.workflow.id))
      .returning()
    this.workflow = updated
    if (from !== status) await auditTransition(this.db, this.actor, this.workflow.id, from, status)
    this.emit({ type: "workflow", workflowId: this.workflow.id, status })
  }

  private audit(step: StepRow, entry: Omit<Parameters<typeof writeAudit>[1], "actor" | "source" | "workflowId" | "stepId" | "tool">) {
    return writeAudit(this.db, { actor: this.actor, source: "intent", workflowId: this.workflow.id, stepId: step.id, tool: step.tool, ...entry })
  }

  private async cancelRequested(): Promise<boolean> {
    if (this.signal.aborted) return false // client disconnected: keep state, do not cancel
    const [row] = await this.db.select({ cancel: t.workflows.cancelRequested }).from(t.workflows).where(eq(t.workflows.id, this.workflow.id))
    return Boolean(row?.cancel)
  }

  /** The one step that fails once in demonstration mode: the first data step. */
  private get simulatedStepKey(): string | null {
    if (!this.workflow.simulateFailure) return null
    const target = this.steps.find((step) => getTool(step.tool)?.kind !== "ui")
    return target?.stepKey ?? null
  }

  /** Demonstration mode for postconditions: the first write, whose change another process undoes before it is re-read. */
  private get simulatedVerificationKey(): string | null {
    if (!this.workflow.simulateVerificationFailure) return null
    const target = this.steps.find((step) => getTool(step.tool)?.kind === "write")
    return target?.stepKey ?? null
  }

  /**
   * Re-reads the state a write promised through its registered read tool. A
   * disagreement or a transient read error gets exactly one more read after a
   * short pause (read-after-write lag); a second disagreement is final.
   */
  private async verifyWrite(tool: AnyTool, input: unknown, output: unknown, ctx: ToolContext): Promise<(VerificationResult & { rechecked: boolean }) | null> {
    const postcondition = tool.postcondition?.(input, output) ?? null
    if (!postcondition) return null
    const attempt = async () => {
      try {
        return await readPostcondition(postcondition, ctx)
      } catch (error) {
        const classified = classifyError(error)
        if (!classified.retryable) throw classified
        return null
      }
    }
    const first = await attempt()
    if (first?.ok) return { ...first, rechecked: false }
    await this.sleep(REREAD_DELAY_MS, this.signal)
    const second = await attempt()
    if (!second) throw new WorkflowError("verification_failed", `The change could not be re-read to confirm it (${postcondition.field}).`, { field: postcondition.field, expected: postcondition.expected, actual: "unreadable" })
    return { ...second, rechecked: true }
  }

  // --- scheduling ------------------------------------------------------------

  async execute(): Promise<WorkflowStatus> {
    await this.log("info", "workflow.started", `Running ${this.steps.length} step${this.steps.length === 1 ? "" : "s"} as ${this.actor.name} (${this.actor.role}).`)
    let failure: { step: StepRow; error: SerializedError } | null = null

    while (!failure) {
      if (await this.cancelRequested()) return this.finishCancelled()
      if (this.signal.aborted) break

      const byKey = new Map(this.steps.map((step) => [step.stepKey, step]))
      const pending = this.steps.filter((step) => step.status === "pending")
      const blocked = pending.filter((step) => step.dependsOn.some((key) => ["failed", "cancelled", "rolled_back"].includes(byKey.get(key)?.status ?? "")))
      for (const step of blocked) {
        await this.setStep(step, { status: "skipped", error: { kind: "precondition_failed", message: "A step it depends on did not complete.", retryable: false } })
      }
      const ready = pending.filter((step) => !blocked.includes(step) && step.dependsOn.every((key) => ["completed", "skipped"].includes(byKey.get(key)?.status ?? "")))
      if (ready.length === 0) break

      const results = await Promise.all(ready.map((step) => this.runStep(step)))
      const failedIndex = results.findIndex((result) => result !== null)
      if (failedIndex >= 0) failure = { step: ready[failedIndex], error: results[failedIndex]! }
    }

    if (this.signal.aborted && !failure) {
      // The stream closed (browser navigated away). State is saved; the run is resumable.
      await this.setWorkflow("planned")
      await this.log("warn", "workflow.paused", "The connection closed; the run was paused and can be resumed.")
      return "planned"
    }
    if (failure) return this.finishFailed(failure.step, failure.error)
    if (this.steps.some((step) => step.status === "awaiting_approval")) {
      await this.setWorkflow("awaiting_approval", { actions: this.actions })
      await this.log("info", "workflow.awaiting_approval", "Waiting for your approval before continuing.")
      this.emit({ type: "done", workflowId: this.workflow.id, status: "awaiting_approval", summary: "Waiting for approval." })
      return "awaiting_approval"
    }
    return this.finishCompleted()
  }

  // --- a single step -----------------------------------------------------------

  /** Returns null on success, skip or approval wait; the error on permanent failure. */
  private async runStep(step: StepRow): Promise<SerializedError | null> {
    const tool = getTool(step.tool)
    if (!tool) {
      const error = new WorkflowError("tool_unavailable", `Tool ${step.tool} is not registered.`).toJSON()
      await this.setStep(step, { status: "failed", error }, { error })
      return error
    }

    // 1. Resolve references and validate against the tool's schema.
    await this.setStep(step, { status: "validating", startedAt: step.startedAt ?? this.now() })
    let input: Record<string, unknown>
    try {
      const resolved = resolveRefs(step.input as Record<string, unknown>, this.outputs)
      const plan = (this.workflow.plan as { steps?: { id: string; skipIfEmpty?: string | null }[] }).steps?.find((entry) => entry.id === step.stepKey)
      const skipField = plan?.skipIfEmpty
      if (skipField && Array.isArray(resolved[skipField]) && (resolved[skipField] as unknown[]).length === 0) {
        await this.setStep(step, { status: "skipped", input: resolved, completedAt: this.now(), durationMs: 0 }, { summary: "Nothing to act on: the previous step found no matching records." })
        await this.log("info", "step.skipped", `${step.title}: nothing to act on.`, step)
        this.outputs.set(step.stepKey, null)
        return null
      }
      input = tool.inputSchema.parse(resolved) as Record<string, unknown>
    } catch (error) {
      const failure = error instanceof WorkflowError ? error : new WorkflowError("invalid_arguments", error instanceof Error && !("issues" in error) ? error.message : "The step's input did not match the tool's schema.", classifyError(error).details)
      return this.failStep(step, failure.toJSON(), 0)
    }

    // 2. Permission check on the server, with permissions freshly loaded from the database.
    const missing = requiredPermissions(tool, input).filter((permission) => !this.actor.permissions.has(permission))
    if (missing.length) {
      await this.db.update(t.workflowSteps).set({ permissionDecision: "denied" }).where(eq(t.workflowSteps.id, step.id))
      await this.audit(step, { action: "permission.denied", status: "denied", permissionDecision: "denied", params: input, error: { kind: "permission_denied", missing } })
      return this.failStep(step, new WorkflowError("permission_denied", `Your role (${this.actor.role}) is missing ${missing.join(", ")}.`, { missing }).toJSON(), 0, false)
    }

    const inputHash = hashInput(input)
    const idempotencyKey = `${this.workflow.id}:${step.stepKey}:${inputHash}`
    const ctx = (signal: AbortSignal): ToolContext => ({
      db: this.db,
      actor: this.actor,
      workflowId: this.workflow.id,
      stepId: step.id,
      idempotencyKey,
      now: this.now(),
      signal,
      log: (message) => void this.log("info", "step.log", message, step),
    })

    // 3. Explicit confirmation for sensitive steps, bound to this exact input. Decided again on the
    // resolved input: a field planned as a {$ref} (e.g. a status taken from an earlier step) may only
    // turn out to be destructive now, so the plan-time flag alone is not enough.
    const confirmationNeeded = step.requiresConfirmation || needsConfirmation(tool, input)
    if (confirmationNeeded && !step.requiresConfirmation) {
      const riskLevel = riskFor(tool, input)
      await this.db.update(t.workflowSteps).set({ requiresConfirmation: true, riskLevel }).where(eq(t.workflowSteps.id, step.id))
      step.requiresConfirmation = true
      step.riskLevel = riskLevel
      await this.log("warn", "step.escalated", `${step.title}: the resolved input needs approval (risk ${riskLevel}).`, step)
    }
    if (confirmationNeeded) {
      const [confirmation] = await this.db.select().from(t.confirmations).where(eq(t.confirmations.stepId, step.id))
      const approved = confirmation?.status === "approved" && (confirmation.details as { inputHash?: string } | null)?.inputHash === inputHash
      if (!approved) {
        if (confirmation?.status === "rejected") return this.failStep(step, new WorkflowError("cancelled", "You rejected this step.").toJSON(), 0, false)
        const summary = tool.confirmationSummary ? await tool.confirmationSummary(input, ctx(this.signal)) : { summary: `${tool.title}: ${tool.expectedResult(input)}`, details: undefined }
        const expiresAt = new Date(this.now().getTime() + (this.options.confirmationTtlMs ?? CONFIRMATION_TTL_MS))
        const details = { inputHash, input, preview: summary.details ?? null }
        const id = confirmation?.id ?? newId("cnf")
        if (confirmation) {
          await this.db.update(t.confirmations).set({ status: "pending", summary: summary.summary, details, requestedAt: this.now(), expiresAt, decidedAt: null, decidedBy: null }).where(eq(t.confirmations.id, confirmation.id))
        } else {
          await this.db.insert(t.confirmations).values({ id, workflowId: this.workflow.id, stepId: step.id, status: "pending", riskLevel: step.riskLevel, summary: summary.summary, details, requestedBy: this.actor.id, expiresAt })
        }
        await this.setStep(step, { status: "awaiting_approval", input, idempotencyKey }, { summary: summary.summary })
        await this.audit(step, { action: "confirmation.requested", status: "pending", permissionDecision: "allowed", confirmationStatus: "pending", params: input })
        this.emit({ type: "confirmation", workflowId: this.workflow.id, stepKey: step.stepKey, confirmationId: id, riskLevel: step.riskLevel, summary: summary.summary, details: summary.details ?? null, expiresAt: expiresAt.toISOString() })
        await this.log("info", "confirmation.requested", `Approval needed: ${summary.summary}`, step)
        return null
      }
      if (confirmation.expiresAt < this.now()) {
        await this.db.update(t.confirmations).set({ status: "expired" }).where(eq(t.confirmations.id, confirmation.id))
        return this.failStep(step, new WorkflowError("precondition_failed", "The approval expired. Run the workflow again.").toJSON(), 0, false)
      }
    }

    // 4. Execute with retries.
    await this.db.update(t.workflowSteps).set({ input, idempotencyKey }).where(eq(t.workflowSteps.id, step.id))
    const started = Date.now()
    let attempt = step.attempts
    while (true) {
      attempt += 1
      await this.setStep(step, { status: "running", attempts: attempt }, {})
      const controller = new AbortController()
      const abort = () => controller.abort()
      this.signal.addEventListener("abort", abort, { once: true })
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        if (tool.preconditions) {
          const check = await tool.preconditions(input, ctx(controller.signal))
          if (!check.ok) throw new WorkflowError(check.kind ?? "precondition_failed", check.reason ?? "A precondition failed.")
        }
        if (this.simulatedStepKey === step.stepKey && attempt === 1) {
          throw new WorkflowError("transient", "Simulated transient failure (demonstration mode): the database connection was reset.", { simulated: true })
        }
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort()
            reject(new WorkflowError("timeout", `${tool.title} did not finish within ${Math.round(tool.timeoutMs / 1000)}s.`))
          }, tool.timeoutMs)
        })
        const { output, effects } = await Promise.race([tool.execute(input, ctx(controller.signal)), timeout])
        clearTimeout(timer)
        let verification: (VerificationResult & { rechecked?: boolean }) | null
        if (tool.kind === "write") {
          // The write ran: keep its output so a failed check can compensate it.
          this.unverifiedWrites.add(step.id)
          await this.setStep(step, { status: "verifying", output: { ...output, _summary: effects.summary } }, { summary: effects.summary })
          if (this.simulatedVerificationKey === step.stepKey && tool.compensate) {
            const undone = await tool.compensate(input, output, ctx(controller.signal))
            await this.log("warn", "step.simulated_interference", `Demonstration mode: another process changed the record before it was re-read (${undone.summary})`, step)
          }
          verification = await this.verifyWrite(tool, input, output, ctx(controller.signal))
          if (verification) {
            const outcome = verification.ok ? "pass" : "fail"
            await this.audit(step, {
              action: verification.ok ? "step.verified" : "step.verification_failed",
              status: verification.ok ? "success" : "failure",
              permissionDecision: "allowed",
              params: { field: verification.field, expected: verification.expected, actual: verification.actual, outcome, rechecked: verification.rechecked, reader: tool.postcondition?.(input, output)?.read.tool },
            })
            await this.log(verification.ok ? "info" : "error", "step.verification", `${step.title}: ${verification.message} ${verification.ok ? "✓" : "✗"}`, step)
          }
        } else {
          verification = tool.verify ? await tool.verify(input, output, ctx(controller.signal)) : null
        }
        if (verification && !verification.ok) {
          const failed = { ok: false, message: verification.message, field: verification.field, expected: verification.expected, actual: verification.actual, rechecked: verification.rechecked }
          await this.setStep(step, { verification: failed }, { verification: failed })
          throw new WorkflowError("verification_failed", verification.message, { field: verification.field, expected: verification.expected, actual: verification.actual, wrote: tool.kind === "write" })
        }

        const actions = (effects.actions ?? []).flatMap((action) => {
          const parsed = AppActionSchema.safeParse(action)
          return parsed.success ? [parsed.data] : []
        })
        this.outputs.set(step.stepKey, output)
        // With "Update the app as the workflow runs" off the browser does not navigate, so the step must not claim it did:
        // it is recorded as skipped, with the reason, in the step, the log and the audit trail.
        const notApplied = tool.kind === "ui" && this.options.applyActions === false
        const summary = notApplied ? unappliedSummary(actions, effects.summary) : effects.summary
        const durationMs = Date.now() - started
        const verificationJson = verification ? { ok: true, message: verification.message, field: verification.field, expected: verification.expected, actual: verification.actual, rechecked: verification.rechecked } : null
        this.unverifiedWrites.delete(step.id)
        const skipReason = notApplied ? unappliedReason(actions) : null
        if (skipReason) {
          await this.setStep(step, { status: "skipped", output: { ...output, _summary: summary, _skipped: skipReason }, error: null, completedAt: this.now(), durationMs }, { summary })
          await this.log("info", "step.skipped", `${step.title}: ${summary}`, step, { reason: skipReason })
          await this.audit(step, { action: "step.skipped", status: "cancelled", permissionDecision: "allowed", confirmationStatus: "not_required", params: { ...input, skippedBecause: "Updating the app is turned off in the Studio (auto-navigation off)." }, durationMs })
          return null
        }
        this.actions.push(...actions)
        await this.setStep(
          step,
          { status: "completed", output: { ...output, _summary: summary }, verification: verificationJson, error: null, completedAt: this.now(), durationMs },
          { summary, verification: verificationJson }
        )
        for (const action of actions) this.emit({ type: "action", workflowId: this.workflow.id, stepKey: step.stepKey, action })
        await this.log("info", "step.completed", `${step.title}: ${summary}`, step)
        await this.audit(step, {
          action: tool.kind === "write" ? "record.updated" : "tool.executed",
          status: "success",
          permissionDecision: "allowed",
          confirmationStatus: step.requiresConfirmation ? "approved" : "not_required",
          params: input,
          previousState: effects.previousState,
          newState: effects.newState,
          recoveryAttempts: attempt - 1,
          durationMs,
        })
        return null
      } catch (raw) {
        clearTimeout(timer)
        const error = classifyError(raw)
        if (this.signal.aborted && error.kind !== "timeout") {
          await this.setStep(step, { status: "pending", attempts: attempt - 1 })
          return null
        }
        const canRetry = error.retryable && attempt < step.maxAttempts
        if (!canRetry) return this.failStep(step, error.toJSON(), Date.now() - started, true, attempt)
        const delay = backoffDelay(attempt, tool.retry, this.random)
        await this.setStep(step, { status: "retrying", error: error.toJSON() }, { error: error.toJSON(), nextRetryMs: delay })
        await this.log("warn", "step.retrying", `${step.title}: ${error.message} Retrying in ${(delay / 1000).toFixed(1)}s (attempt ${attempt + 1} of ${step.maxAttempts}).`, step, { kind: error.kind, delay })
        await this.audit(step, { action: "tool.retry", status: "failure", permissionDecision: "allowed", params: input, error: error.toJSON(), recoveryAttempts: attempt })
        try {
          await this.sleep(delay, this.signal)
        } catch {
          await this.setStep(step, { status: "pending", attempts: attempt })
          return null
        }
      } finally {
        this.signal.removeEventListener("abort", abort)
      }
    }
  }

  private async failStep(step: StepRow, error: SerializedError, durationMs: number, audit = true, attempts?: number): Promise<SerializedError> {
    await this.setStep(step, { status: "failed", error, completedAt: this.now(), durationMs, ...(attempts ? { attempts } : {}) }, { error })
    await this.log("error", "step.failed", `${step.title} failed: ${error.message}`, step, { kind: error.kind })
    if (audit) await this.audit(step, { action: "tool.failed", status: "failure", permissionDecision: step.permissionDecision === "denied" ? "denied" : "allowed", params: step.input, error, recoveryAttempts: Math.max(0, (attempts ?? step.attempts) - 1), durationMs })
    return error
  }

  // --- endings ---------------------------------------------------------------

  async compensateCompleted(reason: string): Promise<string[]> {
    const notes: string[] = []
    // Completed writes, and a write that ran but whose postcondition failed: both changed data.
    const completed = this.steps.filter((step) => step.status === "completed" || this.unverifiedWrites.has(step.id)).reverse()
    for (const step of completed) {
      const tool = getTool(step.tool)
      if (!tool || tool.kind !== "write" || !tool.compensate) continue
      try {
        const controller = new AbortController()
        const result = await tool.compensate(step.input, step.output, {
          db: this.db,
          actor: this.actor,
          workflowId: this.workflow.id,
          stepId: step.id,
          idempotencyKey: step.idempotencyKey ?? `${this.workflow.id}:${step.stepKey}`,
          now: this.now(),
          signal: controller.signal,
          log: () => {},
        })
        await this.setStep(step, { status: "rolled_back" }, { summary: result.summary })
        await this.log("warn", "step.rolled_back", `${step.title}: ${result.summary}`, step)
        await this.audit(step, { action: "record.rolled_back", status: "success", permissionDecision: "allowed", params: { reason }, previousState: step.output, newState: result.restored ?? null })
        notes.push(result.summary)
      } catch (error) {
        const serialized = serialize(error)
        await this.log("error", "step.rollback_failed", `${step.title}: rollback failed (${serialized.message}).`, step)
        await this.audit(step, { action: "record.rollback_failed", status: "failure", permissionDecision: "allowed", error: serialized })
      }
    }
    return notes
  }

  private async skipRemaining() {
    for (const step of this.steps.filter((entry) => entry.status === "pending" || entry.status === "awaiting_approval")) {
      await this.setStep(step, { status: "skipped" })
    }
  }

  private async finishFailed(step: StepRow, error: SerializedError): Promise<WorkflowStatus> {
    await this.skipRemaining()
    const wroteUnverified = this.unverifiedWrites.has(step.id)
    const rolledBack = await this.compensateCompleted(`Step ${step.stepKey} failed: ${error.message}`)
    if (error.kind === "verification_failed" && (wroteUnverified || rolledBack.length > 0)) return this.finishRolledBack(step, error, rolledBack)
    const summary = `Stopped at "${step.title}": ${error.message}${rolledBack.length ? ` Rolled back: ${rolledBack.join(" ")}` : ""}`
    await this.setWorkflow("failed", { error: { ...error, stepKey: step.stepKey, rolledBack }, result: { summary, actions: this.actions.length }, actions: this.actions, completedAt: this.now(), durationMs: this.elapsed() })
    await writeAudit(this.db, { actor: this.actor, source: "intent", workflowId: this.workflow.id, action: "workflow.failed", status: "failure", permissionDecision: error.kind === "permission_denied" ? "denied" : "allowed", error, durationMs: this.elapsed() })
    logEvent("warn", "workflow.failed", { workflowId: this.workflow.id, userId: this.actor.id, stepKey: step.stepKey, tool: step.tool, errorKind: error.kind, rolledBack: rolledBack.length, durationMs: this.elapsed() })
    this.emit({ type: "done", workflowId: this.workflow.id, status: "failed", summary })
    return "failed"
  }

  /** A write's postcondition did not hold: every change of the run was undone, explained in plain words. */
  private async finishRolledBack(step: StepRow, error: SerializedError, rolledBack: string[]): Promise<WorkflowStatus> {
    const details = (error.details ?? {}) as { field?: string; expected?: unknown; actual?: unknown }
    const found = details.field ? `re-reading it found ${details.field} "${String(details.actual)}" instead of "${String(details.expected)}"` : error.message
    const summary = `"${step.title}" could not be confirmed: ${found}. ${rolledBack.length ? `Every change this run made was undone (${rolledBack.join(" ")}).` : "Nothing was left changed."}`
    await this.setWorkflow("rolled_back", { error: { ...error, stepKey: step.stepKey, rolledBack }, result: { summary, actions: this.actions.length }, actions: this.actions, completedAt: this.now(), durationMs: this.elapsed() })
    await writeAudit(this.db, {
      actor: this.actor,
      source: "intent",
      workflowId: this.workflow.id,
      stepId: step.id,
      tool: step.tool,
      action: "workflow.rolled_back",
      status: "failure",
      permissionDecision: "allowed",
      params: { reason: summary, field: details.field, expected: details.expected, actual: details.actual, outcome: "rolled_back" },
      error,
      durationMs: this.elapsed(),
    })
    logEvent("warn", "workflow.rolled_back", { workflowId: this.workflow.id, userId: this.actor.id, stepKey: step.stepKey, tool: step.tool, rolledBack: rolledBack.length, durationMs: this.elapsed() })
    this.emit({ type: "done", workflowId: this.workflow.id, status: "rolled_back", summary })
    return "rolled_back"
  }

  private async finishCompleted(): Promise<WorkflowStatus> {
    // Verifying: result counts, the filters actually applied, and every write's postcondition.
    await this.setWorkflow("verifying")
    const checks = runChecks(
      this.workflow.intent as Pick<Intent, "filters">,
      this.steps.map((step) => ({ stepKey: step.stepKey, tool: step.tool, kind: getTool(step.tool)?.kind ?? "ui", status: step.status, input: step.input, output: step.output, verification: step.verification }))
    )
    this.emit({ type: "checks", workflowId: this.workflow.id, checks })
    const failedChecks = checks.filter((check) => !check.ok)
    await writeAudit(this.db, {
      actor: this.actor,
      source: "intent",
      workflowId: this.workflow.id,
      action: failedChecks.length ? "workflow.verification_failed" : "workflow.verified",
      status: failedChecks.length ? "failure" : "success",
      permissionDecision: "allowed",
      params: { checks },
    })
    if (failedChecks.length) {
      const last = this.steps.filter((step) => step.status === "completed").at(-1) ?? this.steps[0]
      const message = `The result does not match the request: ${failedChecks.map((check) => `${check.label}: expected ${check.expected}, found ${check.actual}`).join("; ")}.`
      return this.finishFailed(last, new WorkflowError("verification_failed", message, { checks }).toJSON())
    }
    const summaries = this.steps
      .filter((step) => step.status === "completed")
      .map((step) => (step.output as { _summary?: string } | null)?._summary)
      .filter((value): value is string => Boolean(value))
    const summary = summaries.join(" ") || "All steps completed."
    await this.setWorkflow("completed", { result: { summary, actions: this.actions.length, checks }, actions: this.actions, error: null, completedAt: this.now(), durationMs: this.elapsed() })
    await writeAudit(this.db, { actor: this.actor, source: "intent", workflowId: this.workflow.id, action: "workflow.completed", status: "success", permissionDecision: "allowed", durationMs: this.elapsed() })
    logEvent("info", "workflow.completed", { workflowId: this.workflow.id, userId: this.actor.id, steps: this.steps.length, retries: this.steps.reduce((sum, step) => sum + Math.max(0, step.attempts - 1), 0), durationMs: this.elapsed() })
    this.emit({ type: "done", workflowId: this.workflow.id, status: "completed", summary })
    return "completed"
  }

  private async finishCancelled(): Promise<WorkflowStatus> {
    for (const step of this.steps.filter((entry) => ["pending", "awaiting_approval", "retrying"].includes(entry.status))) await this.setStep(step, { status: "cancelled" })
    await this.setWorkflow("cancelled", { actions: this.actions, completedAt: this.now(), durationMs: this.elapsed(), result: { summary: "Cancelled by the user." } })
    await writeAudit(this.db, { actor: this.actor, source: "intent", workflowId: this.workflow.id, action: "workflow.cancelled", status: "cancelled", permissionDecision: "allowed" })
    this.emit({ type: "done", workflowId: this.workflow.id, status: "cancelled", summary: "Cancelled." })
    return "cancelled"
  }

  private elapsed(): number {
    const previous = this.workflow.durationMs ?? 0
    return previous + (Date.now() - this.started)
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

async function loadOwned(db: Database, actor: Actor, workflowId: string): Promise<WorkflowRow> {
  const [workflow] = await db.select().from(t.workflows).where(eq(t.workflows.id, workflowId))
  // Ownership: a user runs and controls only their own workflows.
  if (!workflow || workflow.userId !== actor.id) throw new WorkflowError("not_found", "Workflow not found.")
  return workflow
}

/**
 * Claims a planned workflow and runs it to completion, an approval wait or a
 * failure. A conditional update makes sure two requests never run it at once.
 */
export async function runWorkflow(db: Database, actor: Actor, workflowId: string, emit: Emit, signal: AbortSignal, options: EngineOptions = {}): Promise<WorkflowStatus> {
  await loadOwned(db, actor, workflowId)
  const now = options.now?.() ?? new Date()
  const stale = new Date(now.getTime() - (options.staleAfterMs ?? STALE_AFTER_MS))
  const [claimed] = await db
    .update(t.workflows)
    .set({ status: "running", updatedAt: now })
    .where(and(eq(t.workflows.id, workflowId), or(eq(t.workflows.status, "planned"), and(inArray(t.workflows.status, ["running", "verifying"]), lt(t.workflows.updatedAt, stale)))))
    .returning()
  if (!claimed) {
    const [current] = await db.select({ status: t.workflows.status }).from(t.workflows).where(eq(t.workflows.id, workflowId))
    throw new WorkflowError("conflict", `The workflow is ${current?.status.replaceAll("_", " ") ?? "unavailable"} and cannot be started now.`, { status: current?.status })
  }
  if (!claimed.startedAt) await db.update(t.workflows).set({ startedAt: now }).where(eq(t.workflows.id, workflowId))
  // Steps left mid-flight by a crashed process go back to pending; idempotency keys protect writes.
  await db.update(t.workflowSteps).set({ status: "pending" }).where(and(eq(t.workflowSteps.workflowId, workflowId), inArray(t.workflowSteps.status, ["validating", "running", "verifying", "retrying"])))
  // Permissions are re-read from the database for the run, never taken from the session token.
  const fresh = (await loadActor(db, actor.id)) ?? actor
  const steps = await db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, workflowId)).orderBy(asc(t.workflowSteps.position))
  emit({ type: "workflow", workflowId, status: "running" })
  await writeAudit(db, { actor: fresh, source: "intent", workflowId, action: "workflow.started", status: "success", permissionDecision: "allowed" })
  await auditTransition(db, fresh, workflowId, "planned", "running")
  try {
    return await new Run(db, fresh, claimed, steps, emit, signal, options).execute()
  } catch (error) {
    const serialized = serialize(error)
    await db.update(t.workflows).set({ status: "failed", error: serialized, completedAt: new Date() }).where(eq(t.workflows.id, workflowId))
    await writeAudit(db, { actor: fresh, source: "intent", workflowId, action: "workflow.failed", status: "failure", permissionDecision: "allowed", error: serialized })
    await auditTransition(db, fresh, workflowId, "running", "failed")
    emit({ type: "done", workflowId, status: "failed", summary: serialized.message })
    return "failed"
  }
}

/** Approves or rejects a pending confirmation. Approval makes the workflow runnable again. */
export async function decideConfirmation(db: Database, actor: Actor, workflowId: string, confirmationId: string, decision: "approved" | "rejected", now = new Date()) {
  await loadOwned(db, actor, workflowId)
  // A decision that arrives after the window closes the run instead of leaving it waiting for ever.
  if (await expireStaleApprovals(db, now, { workflowId })) throw new WorkflowError("precondition_failed", APPROVAL_EXPIRED_MESSAGE)
  const workflow = await loadOwned(db, actor, workflowId)
  const [confirmation] = await db.select().from(t.confirmations).where(and(eq(t.confirmations.id, confirmationId), eq(t.confirmations.workflowId, workflowId)))
  if (!confirmation) throw new WorkflowError("not_found", "Confirmation not found.")
  if (confirmation.status !== "pending") throw new WorkflowError("conflict", `This confirmation is already ${confirmation.status}.`)
  if (workflow.status !== "awaiting_approval") throw new WorkflowError("conflict", "The workflow is not waiting for approval.")
  const [step] = await db.select().from(t.workflowSteps).where(eq(t.workflowSteps.id, confirmation.stepId))
  const expired = confirmation.expiresAt < now
  const status = expired ? "expired" : decision
  const [updated] = await db
    .update(t.confirmations)
    .set({ status, decidedBy: actor.id, decidedAt: now })
    .where(and(eq(t.confirmations.id, confirmationId), eq(t.confirmations.status, "pending")))
    .returning()
  if (!updated) throw new WorkflowError("conflict", "This confirmation was already decided.")
  await writeAudit(db, {
    actor,
    source: "intent",
    workflowId,
    stepId: step?.id,
    tool: step?.tool,
    action: `confirmation.${status}`,
    status: status === "approved" ? "success" : status === "rejected" ? "cancelled" : "failure",
    permissionDecision: "allowed",
    confirmationStatus: status,
    params: (confirmation.details as { input?: unknown } | null)?.input,
  })
  if (expired) throw new WorkflowError("precondition_failed", "The approval window expired. Run the workflow again.")

  // Only a workflow that is still waiting moves on: a cancel that landed in between wins.
  const [moved] = await db
    .update(t.workflows)
    .set(decision === "approved" ? { status: "planned", updatedAt: now } : { status: "cancelled", completedAt: now, updatedAt: now, result: { summary: `Rejected by ${actor.name}; no changes were made.` } })
    .where(and(eq(t.workflows.id, workflowId), eq(t.workflows.status, "awaiting_approval"), eq(t.workflows.cancelRequested, false)))
    .returning({ id: t.workflows.id })
  if (!moved) throw new WorkflowError("conflict", "The workflow was cancelled before the decision was applied.")
  await auditTransition(db, actor, workflowId, "awaiting_approval", decision === "approved" ? "planned" : "cancelled")

  if (decision === "approved") {
    if (step) await db.update(t.workflowSteps).set({ status: "pending" }).where(eq(t.workflowSteps.id, step.id))
    await db.insert(t.executionLogs).values({ workflowId, stepId: step?.id ?? null, level: "info", event: "confirmation.approved", message: `Approved by ${actor.name}.` })
    return { status: "planned" as const }
  }
  // Rejection: the step and everything after it is skipped; nothing is changed.
  if (step) await db.update(t.workflowSteps).set({ status: "skipped", error: { kind: "cancelled", message: "Rejected by the user.", retryable: false } }).where(eq(t.workflowSteps.id, step.id))
  await db.update(t.workflowSteps).set({ status: "skipped" }).where(and(eq(t.workflowSteps.workflowId, workflowId), inArray(t.workflowSteps.status, ["pending", "awaiting_approval"])))
  await db.insert(t.executionLogs).values({ workflowId, stepId: step?.id ?? null, level: "warn", event: "confirmation.rejected", message: `Rejected by ${actor.name}. No changes were made.` })
  return { status: "cancelled" as const }
}

/** Requests cancellation. A running engine stops before its next step; an idle workflow stops at once. */
export async function cancelWorkflow(db: Database, actor: Actor, workflowId: string, now = new Date()) {
  const workflow = await loadOwned(db, actor, workflowId)
  if (!["planned", "running", "awaiting_approval"].includes(workflow.status)) throw new WorkflowError("conflict", `A ${workflow.status.replaceAll("_", " ")} workflow cannot be cancelled.`)
  await db.update(t.workflows).set({ cancelRequested: true, updatedAt: now }).where(eq(t.workflows.id, workflowId))
  // Stop at once only if nothing claimed the run in the meantime; a running engine sees the flag before its next step.
  const [stopped] = await db
    .update(t.workflows)
    .set({ status: "cancelled", completedAt: now, result: { summary: "Cancelled by the user." } })
    .where(and(eq(t.workflows.id, workflowId), inArray(t.workflows.status, ["planned", "awaiting_approval"])))
    .returning({ id: t.workflows.id })
  if (stopped) {
    await db.update(t.workflowSteps).set({ status: "cancelled" }).where(and(eq(t.workflowSteps.workflowId, workflowId), inArray(t.workflowSteps.status, ["pending", "awaiting_approval"])))
    await db.update(t.confirmations).set({ status: "expired" }).where(and(eq(t.confirmations.workflowId, workflowId), eq(t.confirmations.status, "pending")))
    await writeAudit(db, { actor, source: "intent", workflowId, action: "workflow.cancelled", status: "cancelled", permissionDecision: "allowed" })
    await auditTransition(db, actor, workflowId, workflow.status as WorkflowStatus, "cancelled")
  }
  return { status: stopped ? ("cancelled" as const) : ("running" as const) }
}

/**
 * Recovery: resets failed and skipped steps so the run can continue from where
 * it stopped. Completed steps keep their outputs. Not offered after a rollback
 * (the undone changes would need to be re-planned) or a permission denial.
 */
export async function retryWorkflow(db: Database, actor: Actor, workflowId: string, now = new Date()) {
  const workflow = await loadOwned(db, actor, workflowId)
  if (workflow.status !== "failed") throw new WorkflowError("conflict", "Only a failed workflow can be retried.")
  const steps = await db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, workflowId))
  if (steps.some((step) => step.status === "rolled_back")) throw new WorkflowError("precondition_failed", "Completed changes were rolled back. Run the command again to re-plan it.")
  if (steps.some((step) => step.permissionDecision === "denied")) throw new WorkflowError("permission_denied", "A step was denied by permissions; retrying would be denied again.")
  // Claim the transition first, so a rollback racing this retry cannot both proceed.
  // A retry is a real retry: the demonstration failure is not injected again.
  const [claimed] = await db
    .update(t.workflows)
    .set({ status: "planned", error: null, cancelRequested: false, simulateFailure: false, completedAt: null, updatedAt: now })
    .where(and(eq(t.workflows.id, workflowId), eq(t.workflows.status, "failed")))
    .returning({ id: t.workflows.id })
  if (!claimed) throw new WorkflowError("conflict", "The workflow changed while retrying; reload it.")
  const reset = steps.filter((step) => ["failed", "skipped", "cancelled"].includes(step.status)).map((step) => step.id)
  if (reset.length) {
    await db.update(t.workflowSteps).set({ status: "pending", attempts: 0, error: null, completedAt: null, durationMs: null }).where(inArray(t.workflowSteps.id, reset))
    // An approval covers one attempt at a sensitive step: after a failure the user approves again.
    await db.update(t.confirmations).set({ status: "expired" }).where(and(inArray(t.confirmations.stepId, reset), eq(t.confirmations.status, "approved")))
  }
  await writeAudit(db, { actor, source: "intent", workflowId, action: "workflow.retry_requested", status: "pending", permissionDecision: "allowed" })
  await auditTransition(db, actor, workflowId, "failed", "planned")
  return { status: "planned" as const }
}

/** Explicit rollback of every completed write in a finished workflow. */
export async function rollbackWorkflow(db: Database, actor: Actor, workflowId: string, emit: Emit = () => {}) {
  const workflow = await loadOwned(db, actor, workflowId)
  if (!["completed", "failed", "cancelled"].includes(workflow.status)) throw new WorkflowError("conflict", "Only a finished workflow can be rolled back.")
  const steps = await db.select().from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, workflowId)).orderBy(asc(t.workflowSteps.position))
  const writes = steps.filter((step) => step.status === "completed" && getTool(step.tool)?.kind === "write" && getTool(step.tool)?.compensate)
  if (writes.length === 0) throw new WorkflowError("precondition_failed", "This workflow made no changes that can be rolled back.")
  const fresh = (await loadActor(db, actor.id)) ?? actor
  for (const step of writes) {
    const tool = getTool(step.tool) as AnyTool
    const missing = requiredPermissions(tool, step.input).filter((permission) => !fresh.permissions.has(permission))
    if (missing.length) throw new WorkflowError("permission_denied", `Rolling back needs ${missing.join(", ")}.`, { missing })
  }
  // Claim before undoing anything: of two rollbacks (or a rollback and a retry) only one proceeds.
  const [claimed] = await db
    .update(t.workflows)
    .set({ status: "rolled_back", updatedAt: new Date() })
    .where(and(eq(t.workflows.id, workflowId), eq(t.workflows.status, workflow.status)))
    .returning({ id: t.workflows.id })
  if (!claimed) throw new WorkflowError("conflict", "The workflow changed while rolling back; reload it.")
  await auditTransition(db, fresh, workflowId, workflow.status as WorkflowStatus, "rolled_back")
  const run = new Run(db, fresh, workflow, steps, emit, new AbortController().signal, {})
  const notes = await run.compensateCompleted("Rollback requested by the user.")
  await db.update(t.workflows).set({ updatedAt: new Date(), result: { summary: `Rolled back: ${notes.join(" ")}` } }).where(eq(t.workflows.id, workflowId))
  await writeAudit(db, { actor: fresh, source: "intent", workflowId, action: "workflow.rolled_back", status: "success", permissionDecision: "allowed", params: { steps: writes.map((step) => step.stepKey) } })
  return { status: "rolled_back" as const, notes }
}
