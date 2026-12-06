import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { WorkflowStatus } from "@/lib/db/schema"
import type { InterpretResult } from "@/lib/intent/interpret"
import { buildPlan, missingPlanPermissions, PlanError } from "@/lib/planner"
import { newId } from "@/lib/queries/common"
import { getTool } from "@/lib/tools/registry"
import type { Actor } from "@/lib/tools/types"

import type { Plan } from "./types"

export interface CreatedWorkflow {
  id: string
  status: WorkflowStatus
  plan: Plan
  message: string | null
  denied: { stepId: string; tool: string; missing: string[] }[]
  discardedProposal: string[] | null
}

const EMPTY_PLAN: Plan = { steps: [], source: "template", optimizations: [], riskLevel: "low", requiredPermissions: [], depth: 0 }

/**
 * Persists an interpreted command as a workflow: clarification, denial (with
 * the missing permissions, audited) or a planned run with pending steps.
 * Nothing executes here.
 */
export async function createWorkflow(db: Database, actor: Actor, interpreted: InterpretResult, options: { simulateFailure: boolean; now: Date }): Promise<CreatedWorkflow> {
  const id = newId("wf")
  const { intent } = interpreted
  let plan = EMPTY_PLAN
  let status: WorkflowStatus = "planned"
  let message: string | null = null
  let discardedProposal: string[] | null = null
  let planIssues: string[] = []

  if (intent.needsClarification) {
    status = "needs_clarification"
    message = intent.clarificationQuestion ?? intent.missingInformation[0] ?? "Please add more detail."
  } else {
    try {
      const built = buildPlan(intent, interpreted.proposedPlan, options.now)
      plan = built.plan
      discardedProposal = built.discardedProposal
    } catch (error) {
      if (!(error instanceof PlanError)) throw error
      status = "needs_clarification"
      planIssues = error.issues
      message = `I understood "${intent.objective}", but there is no supported way to do it yet. Try one of the suggested objectives.`
    }
  }

  const denied = status === "planned" ? missingPlanPermissions(plan, actor) : []
  if (denied.length) {
    status = "denied"
    const missing = [...new Set(denied.flatMap((entry) => entry.missing))]
    message = `Your role (${actor.role}) cannot run this workflow: it needs ${missing.join(", ")}. Nothing was executed.`
  }

  await db.insert(t.workflows).values({
    id,
    userId: actor.id,
    command: interpreted.command,
    objective: intent.objective,
    status,
    riskLevel: plan.riskLevel,
    intent: { ...intent, injection: interpreted.injection, fallbackReason: interpreted.fallbackReason, planIssues, discardedProposal, followUp: interpreted.followUp ?? null },
    plan,
    interpreter: interpreted.interpreter,
    simulateFailure: options.simulateFailure,
    error: status === "denied" ? { kind: "permission_denied", message, retryable: false, details: denied } : status === "needs_clarification" ? { kind: "missing_information", message, retryable: false } : null,
    completedAt: status === "planned" ? null : options.now,
    durationMs: status === "planned" ? null : 0,
  })

  if (plan.steps.length) {
    await db.insert(t.workflowSteps).values(
      plan.steps.map((step, position) => {
        const deniedStep = denied.find((entry) => entry.stepId === step.id)
        const tool = getTool(step.tool)!
        return {
          id: newId("stp"),
          workflowId: id,
          stepKey: step.id,
          position,
          tool: step.tool,
          title: step.title,
          input: step.input,
          dependsOn: step.dependsOn,
          status: status === "denied" ? (deniedStep ? "failed" : "skipped") : "pending",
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

  const base = { actor, source: "intent" as const, workflowId: id, command: interpreted.command, intent: interpreted.followUp ? { ...intent, followUp: interpreted.followUp } : intent }
  if (interpreted.injection) {
    await writeAudit(db, { ...base, action: "intent.rejected", status: "denied", permissionDecision: "not_required", error: { kind: "prompt_injection", reasons: interpreted.injection } })
  } else if (status === "needs_clarification") {
    await writeAudit(db, { ...base, action: "workflow.clarification_requested", status: "pending", permissionDecision: "not_required", error: planIssues.length ? { planIssues } : undefined })
  } else if (status === "denied") {
    await writeAudit(db, {
      ...base,
      action: "permission.denied",
      status: "denied",
      permissionDecision: "denied",
      params: { steps: plan.steps.map((step) => ({ id: step.id, tool: step.tool, input: step.input })) },
      error: { kind: "permission_denied", details: denied },
    })
  } else {
    await writeAudit(db, {
      ...base,
      action: "workflow.planned",
      status: "success",
      permissionDecision: "allowed",
      params: { source: plan.source, steps: plan.steps.map((step) => ({ id: step.id, tool: step.tool, input: step.input, dependsOn: step.dependsOn })), simulateFailure: options.simulateFailure },
    })
  }

  return { id, status, plan, message, denied, discardedProposal }
}
