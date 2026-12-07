import { and, asc, eq } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { normalizeCommand } from "@/lib/security/injection"
import { WorkflowError } from "@/lib/workflow/errors"

import { recordsFromOutputs, resolveFollowUp, type FollowUpContext } from "./follow-up"
import { interpret, type InterpretOptions, type InterpretResult } from "./interpret"
import { clarification } from "./rules"

/**
 * Interprets a command, as a follow-up to the user's previous workflow when
 * one is given. The previous workflow is loaded here, on the server, and only
 * if it belongs to the user: a client can point at a workflow id, never
 * supply the context itself.
 */
export async function interpretInContext(db: Database, userId: string, command: string, contextWorkflowId: string | null | undefined, signal?: AbortSignal, options: InterpretOptions = {}): Promise<InterpretResult> {
  const context = contextWorkflowId ? await loadContext(db, userId, contextWorkflowId) : null
  const typed = normalizeCommand(command)
  const followUp = context && typed ? resolveFollowUp(typed, context) : null

  if (followUp?.kind === "ambiguous") {
    return { command: typed, intent: clarification(typed, followUp.question), proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null }
  }
  if (followUp?.kind === "resolved") {
    const interpreted = await interpret(followUp.command, signal, options)
    // Keep what the user typed as the command; the rewrite is stored and shown alongside it.
    return { ...interpreted, command: typed, followUp: { fromWorkflowId: context!.workflowId, resolvedCommand: followUp.command, note: followUp.note } }
  }
  return interpret(command, signal, options)
}

export async function loadContext(db: Database, userId: string, workflowId: string): Promise<FollowUpContext> {
  const [previous] = await db
    .select({ id: t.workflows.id, command: t.workflows.command, objective: t.workflows.objective, intent: t.workflows.intent })
    .from(t.workflows)
    .where(and(eq(t.workflows.id, workflowId), eq(t.workflows.userId, userId)))
    .limit(1)
  if (!previous) throw new WorkflowError("not_found", "The previous workflow was not found.")
  const steps = await db.select({ output: t.workflowSteps.output }).from(t.workflowSteps).where(eq(t.workflowSteps.workflowId, workflowId)).orderBy(asc(t.workflowSteps.position))
  const resolved = (previous.intent as { followUp?: { resolvedCommand?: string } | null }).followUp?.resolvedCommand
  return { workflowId: previous.id, command: resolved ?? previous.command, objective: previous.objective, records: recordsFromOutputs(steps.map((step) => step.output)) }
}
