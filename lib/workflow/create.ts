import { and, eq } from "drizzle-orm"

import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { WorkflowStatus } from "@/lib/db/schema"
import { applyPatch, patchFromText, resolveIntent, writePermission, type Resolved } from "@/lib/intent/clarify"
import { interpretInContext } from "@/lib/intent/contextual"
import type { InterpretOptions, InterpretResult } from "@/lib/intent/interpret"
import { isUnsupported, parseDateRange } from "@/lib/intent/rules"
import { EMPTY_FILTERS, IntentSchema, type Clarification, type ClarificationField, type Intent, type IntentPatch } from "@/lib/intent/schema"
import { buildPlan, intendedRisk, missingPlanPermissions, PlanError } from "@/lib/planner"
import { newId } from "@/lib/queries/common"
import { getTool } from "@/lib/tools/registry"
import type { Actor } from "@/lib/tools/types"

import { WorkflowError } from "./errors"
import { auditTransition } from "./transitions"
import type { Plan } from "./types"

export interface CreatedWorkflow {
  id: string
  status: WorkflowStatus
  plan: Plan
  message: string | null
  denied: { stepId: string; tool: string; missing: string[] }[]
  discardedProposal: string[] | null
  clarification: Clarification | null
}

const EMPTY_PLAN: Plan = { steps: [], source: "template", optimizations: [], riskLevel: "low", requiredPermissions: [], depth: 0 }

/** "orders:update" → "update orders"; "data:export" → "export data". */
function permissionPhrase(permission: string): string {
  const [noun, verb] = permission.split(":")
  const verbs: Record<string, string> = { read: "view", write: "change", update: "update", create: "create", generate: "generate", export: "export", execute: "run", manage: "manage", read_all: "view all" }
  return `${verbs[verb] ?? verb} ${noun}`
}

/** The inline denial: "Denied: Viewer role cannot update orders." */
export function denialMessage(role: string, missing: string[]): string {
  const phrases = [...new Set(missing.map(permissionPhrase))]
  const list = phrases.length > 1 ? `${phrases.slice(0, -1).join(", ")} or ${phrases.at(-1)}` : phrases[0]
  return `Denied: ${role[0].toUpperCase()}${role.slice(1)} role cannot ${list}. Nothing was run.`
}

interface Decision {
  intent: Intent
  status: WorkflowStatus
  plan: Plan
  message: string | null
  denied: CreatedWorkflow["denied"]
  discardedProposal: string[] | null
  planIssues: string[]
  resolved: Resolved
  errorKind: string | null
}

/**
 * Interpreted command → clarification, refusal, denial or a validated plan.
 * Entities are resolved and ambiguities asked about before planning; the
 * permission check runs on the server for every planned step. Nothing executes.
 */
async function decide(db: Database, actor: Actor, interpreted: InterpretResult, now: Date, answered: ClarificationField[]): Promise<Decision> {
  const decision = await decideStatus(db, actor, interpreted, now, answered)
  // No steps yet (a question, a refusal, a denial before planning): the run still carries the risk of what it
  // would do, from the registry, so a clarification about "Cancel Ravi's order" is shown as high risk throughout.
  if (decision.plan.steps.length === 0 && !interpreted.injection) decision.plan = { ...decision.plan, riskLevel: intendedRisk(decision.intent) }
  return decision
}

async function decideStatus(db: Database, actor: Actor, interpreted: InterpretResult, now: Date, answered: ClarificationField[]): Promise<Decision> {
  const none: Resolved = { intent: interpreted.intent, clarification: null, resolutions: {}, lookups: [] }
  const base = { plan: EMPTY_PLAN, denied: [], discardedProposal: null, planIssues: [], resolved: none, errorKind: null }

  // Injection: refused outright, never planned, never answered.
  if (interpreted.injection) {
    return { ...base, intent: interpreted.intent, status: "needs_clarification", message: `Refused: this request looks like a prompt-injection attempt (it ${interpreted.injection.join(" and ")}). Nothing was run and the attempt is recorded in the audit log. Describe the business outcome you want instead.`, errorKind: "prompt_injection" }
  }
  // The model failed or timed out and the rules could not read the request either: a failed run with a retry.
  if (interpreted.fallbackReason && isUnsupported(interpreted.intent)) {
    return { ...base, intent: interpreted.intent, status: "failed", message: `The request could not be interpreted right now (${interpreted.fallbackReason.replace(/\.$/, "")}). Nothing was run. Try again.`, errorKind: "interpretation_failed" }
  }

  // A change the role cannot make is denied without record lookups or questions about which record.
  const needed = writePermission(interpreted.intent)
  const cannotWrite = needed !== null && !actor.permissions.has(needed)
  const resolved = cannotWrite ? none : await resolveIntent(interpreted.intent, { db, actor, now, command: interpreted.command, answered })
  const intent = resolved.intent
  if (resolved.clarification) {
    return { ...base, intent, resolved, status: "needs_clarification", message: resolved.clarification.question, errorKind: "missing_information" }
  }

  let plan = EMPTY_PLAN
  let discardedProposal: string[] | null = null
  try {
    const built = buildPlan(intent, interpreted.proposedPlan)
    plan = built.plan
    discardedProposal = built.discardedProposal
  } catch (error) {
    if (!(error instanceof PlanError)) throw error
    if (cannotWrite) {
      // The record is not settled (a name, no number), but the role could not change it anyway.
      const tool = intent.module === "tickets" ? "updateTicketStatus" : "updateOrderStatus"
      return { ...base, intent, status: "denied", denied: [{ stepId: "s1", tool, missing: [needed] }], message: denialMessage(actor.role, [needed]), errorKind: "permission_denied" }
    }
    // Understood, but no registered tools can do it: refuse with suggestions, like an unsupported request.
    const unsupported = await resolveIntent({ ...intent, needsClarification: true, clarificationQuestion: "I could not map this to a supported operation." }, { db, actor, now, command: interpreted.command, answered })
    return { ...base, intent, resolved: unsupported, status: "needs_clarification", message: unsupported.clarification?.question ?? "There is no supported way to do this yet.", planIssues: error.issues, errorKind: "missing_information" }
  }

  const denied = missingPlanPermissions(plan, actor)
  if (denied.length) {
    const missing = [...new Set(denied.flatMap((entry) => entry.missing))]
    return { ...base, intent, resolved, plan, discardedProposal, denied, status: "denied", message: denialMessage(actor.role, missing), errorKind: "permission_denied" }
  }
  return { ...base, intent, resolved, plan, discardedProposal, status: "planned", message: null }
}

function storedIntent(decision: Decision, interpreted: InterpretResult, answered: ClarificationField[], answers: { question: string; field: string; answer: string }[]) {
  return {
    ...decision.intent,
    injection: interpreted.injection,
    fallbackReason: interpreted.fallbackReason,
    planIssues: decision.planIssues,
    discardedProposal: decision.discardedProposal,
    followUp: interpreted.followUp ?? null,
    clarification: decision.resolved.clarification,
    clarificationResolutions: decision.resolved.resolutions,
    answered,
    answers,
    lookups: decision.resolved.lookups,
  }
}

function errorFor(decision: Decision) {
  if (decision.status === "planned") return null
  return { kind: decision.errorKind ?? "missing_information", message: decision.message, retryable: decision.status === "failed", ...(decision.status === "denied" ? { details: decision.denied } : {}) }
}

async function insertSteps(db: Database, workflowId: string, decision: Decision) {
  if (!decision.plan.steps.length) return
  await db.insert(t.workflowSteps).values(
    decision.plan.steps.map((step, position) => {
      const deniedStep = decision.denied.find((entry) => entry.stepId === step.id)
      const tool = getTool(step.tool)!
      return {
        id: newId("stp"),
        workflowId,
        stepKey: step.id,
        position,
        tool: step.tool,
        title: step.title,
        input: step.input,
        dependsOn: step.dependsOn,
        status: decision.status === "denied" ? (deniedStep ? "failed" : "skipped") : "pending",
        riskLevel: step.risk,
        requiredPermissions: step.requiredPermissions,
        permissionDecision: deniedStep ? "denied" : "allowed",
        requiresConfirmation: step.requiresConfirmation,
        expectedResult: step.expectedResult,
        maxAttempts: tool.retry.maxAttempts,
        error: deniedStep ? { kind: "permission_denied", message: `Missing ${deniedStep.missing.join(", ")}.`, retryable: false } : null,
      }
    })
  )
}

async function auditDecision(db: Database, actor: Actor, workflowId: string, interpreted: InterpretResult, decision: Decision, simulate: { simulateFailure: boolean; simulateVerificationFailure: boolean }) {
  const base = { actor, source: "intent" as const, workflowId, command: interpreted.command, intent: interpreted.followUp ? { ...decision.intent, followUp: interpreted.followUp } : decision.intent }
  for (const lookup of decision.resolved.lookups) {
    await writeAudit(db, { ...base, action: "entity.lookup", tool: lookup.tool, status: "success", permissionDecision: "allowed", params: lookup.input, newState: { matches: lookup.matches } })
  }
  if (interpreted.injection) {
    await writeAudit(db, { ...base, action: "intent.rejected", status: "denied", permissionDecision: "not_required", error: { kind: "prompt_injection", reasons: interpreted.injection, message: decision.message } })
  } else if (decision.status === "failed") {
    await writeAudit(db, { ...base, action: "workflow.failed", status: "failure", permissionDecision: "not_required", error: { kind: decision.errorKind, message: decision.message, fallbackReason: interpreted.fallbackReason } })
  } else if (decision.status === "needs_clarification") {
    const clarification = decision.resolved.clarification
    await writeAudit(db, { ...base, action: "workflow.clarification_requested", status: "pending", permissionDecision: "not_required", params: clarification ? { question: clarification.question, field: clarification.field, options: clarification.options } : { question: decision.message }, error: decision.planIssues.length ? { planIssues: decision.planIssues } : undefined })
  } else if (decision.status === "denied") {
    await writeAudit(db, {
      ...base,
      action: "permission.denied",
      status: "denied",
      permissionDecision: "denied",
      params: { steps: decision.plan.steps.map((step) => ({ id: step.id, tool: step.tool, input: step.input })) },
      error: { kind: "permission_denied", message: decision.message, details: decision.denied },
    })
  } else {
    await writeAudit(db, {
      ...base,
      action: "workflow.planned",
      status: "success",
      permissionDecision: "allowed",
      params: { source: decision.plan.source, steps: decision.plan.steps.map((step) => ({ id: step.id, tool: step.tool, input: step.input, dependsOn: step.dependsOn })), ...simulate },
    })
  }
}

/**
 * Persists an interpreted command as a workflow: a question, a refusal, a
 * denial (audited, with the missing permissions) or a planned run with
 * pending steps. Nothing executes here.
 */
export async function createWorkflow(
  db: Database,
  actor: Actor,
  interpreted: InterpretResult,
  options: { simulateFailure: boolean; simulateVerificationFailure?: boolean; now: Date }
): Promise<CreatedWorkflow> {
  const id = newId("wf")
  const decision = await decide(db, actor, interpreted, options.now, [])
  const simulate = { simulateFailure: options.simulateFailure, simulateVerificationFailure: options.simulateVerificationFailure ?? false }
  const planned = decision.status === "planned"

  await db.insert(t.workflows).values({
    id,
    userId: actor.id,
    command: interpreted.command,
    objective: decision.intent.objective,
    status: decision.status,
    riskLevel: decision.plan.riskLevel,
    intent: storedIntent(decision, interpreted, [], []),
    plan: decision.plan,
    interpreter: interpreted.interpreter,
    ...simulate,
    error: errorFor(decision),
    completedAt: planned || decision.status === "needs_clarification" ? null : options.now,
    durationMs: planned || decision.status === "needs_clarification" ? null : 0,
  })
  await insertSteps(db, id, decision)
  await auditDecision(db, actor, id, interpreted, decision, simulate)
  await auditTransition(db, actor, id, "interpreting", decision.status, decision.resolved.clarification ? { question: decision.resolved.clarification.question, field: decision.resolved.clarification.field } : decision.message ? { reason: decision.message } : undefined)

  return { id, status: decision.status, plan: decision.plan, message: decision.message, denied: decision.denied, discardedProposal: decision.discardedProposal, clarification: decision.resolved.clarification }
}

type StoredIntent = Intent & {
  clarification?: Clarification | null
  clarificationResolutions?: Record<string, IntentPatch>
  answered?: ClarificationField[]
  answers?: { question: string; field: string; answer: string }[]
  followUp?: InterpretResult["followUp"]
  injection?: string[] | null
}

export interface ClarificationAnswer {
  /** The value of a one-click option. */
  value?: string
  /** A free-text answer. */
  text?: string
}

/**
 * Merges the user's answer into the original intent and re-plans the same
 * workflow: a chosen option applies its stored patch; free text is parsed for
 * the field asked about, or appended to the command and interpreted again.
 * The result may be another question, a denial or a planned run.
 */
export async function answerClarification(db: Database, actor: Actor, workflowId: string, answer: ClarificationAnswer, options: { now: Date; signal?: AbortSignal; interpret?: InterpretOptions }): Promise<CreatedWorkflow> {
  const [workflow] = await db.select().from(t.workflows).where(and(eq(t.workflows.id, workflowId), eq(t.workflows.userId, actor.id))).limit(1)
  if (!workflow) throw new WorkflowError("not_found", "Workflow not found.")
  if (workflow.status !== "needs_clarification") throw new WorkflowError("conflict", "This workflow is not waiting for an answer.")
  const stored = workflow.intent as StoredIntent
  const question = stored.clarification
  if (!question || stored.injection) throw new WorkflowError("conflict", "This request was refused; it cannot be answered. Start a new one.")

  const optionPatch = answer.value ? stored.clarificationResolutions?.[answer.value] : undefined
  if (answer.value && !optionPatch) throw new WorkflowError("invalid_arguments", "That option is not one of the choices offered.")
  const text = answer.text?.trim().slice(0, 300) ?? ""
  if (!optionPatch && !text) throw new WorkflowError("invalid_arguments", "Choose an option or type an answer.")
  const answerLabel = optionPatch ? (question.options.find((option) => option.value === answer.value)?.label ?? answer.value!) : text

  const answered = [...new Set([...(stored.answered ?? []), question.field])]
  const answers = [...(stored.answers ?? []), { question: question.question, field: question.field, answer: answerLabel }]
  const patch = optionPatch ?? patchFromText(question.field, text, parseDateRange)

  let interpreted: InterpretResult
  if (patch && !patch.command) {
    // The stored intent without the bookkeeping fields (Zod drops unknown keys).
    // Runs stored before a filter field existed lack it: fill the gaps with null.
    const intent = IntentSchema.parse({ ...stored, filters: { ...EMPTY_FILTERS, ...stored.filters } })
    interpreted = { command: workflow.command, intent: applyPatch(intent, patch), proposedPlan: [], interpreter: workflow.interpreter, fallbackReason: null, injection: null, followUp: stored.followUp ?? null }
  } else {
    // A suggested objective replaces the command; other free text is added to it and interpreted again.
    const command = patch?.command ?? `${workflow.command} (${text})`
    const fresh = await interpretInContext(db, actor.id, command, null, options.signal, options.interpret ?? {})
    interpreted = { ...fresh, command: patch?.command ? fresh.command : workflow.command }
  }

  const decision = await decide(db, actor, interpreted, options.now, answered)
  const [moved] = await db
    .update(t.workflows)
    .set({
      command: interpreted.command,
      objective: decision.intent.objective,
      status: decision.status,
      riskLevel: decision.plan.riskLevel,
      intent: storedIntent(decision, interpreted, answered, answers),
      plan: decision.plan,
      interpreter: interpreted.interpreter,
      error: errorFor(decision),
      completedAt: decision.status === "planned" || decision.status === "needs_clarification" ? null : options.now,
      updatedAt: options.now,
    })
    .where(and(eq(t.workflows.id, workflowId), eq(t.workflows.status, "needs_clarification")))
    .returning({ id: t.workflows.id })
  if (!moved) throw new WorkflowError("conflict", "This question was already answered.")
  await insertSteps(db, workflowId, decision)
  await writeAudit(db, { actor, source: "intent", workflowId, command: interpreted.command, action: "workflow.clarification_answered", status: "success", permissionDecision: "not_required", params: { question: question.question, field: question.field, answer: answerLabel, kind: optionPatch ? "option" : "text" } })
  await auditDecision(db, actor, workflowId, interpreted, decision, { simulateFailure: workflow.simulateFailure, simulateVerificationFailure: workflow.simulateVerificationFailure })
  await auditTransition(db, actor, workflowId, "needs_clarification", decision.status, { question: question.question, answer: answerLabel, ...(decision.resolved.clarification ? { nextQuestion: decision.resolved.clarification.question } : {}) })
  return { id: workflowId, status: decision.status, plan: decision.plan, message: decision.message, denied: decision.denied, discardedProposal: decision.discardedProposal, clarification: decision.resolved.clarification }
}
