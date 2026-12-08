import { z } from "zod"

import { ApiError, handler, json, readJson } from "@/lib/api/http"
import { hitRateLimit } from "@/lib/auth/rate-limit"
import { interpretInContext } from "@/lib/intent/contextual"
import type { InterpretResult } from "@/lib/intent/interpret"
import { clarification } from "@/lib/intent/rules"
import { errorFields, logEvent } from "@/lib/observability/log"
import { normalizeCommand } from "@/lib/security/injection"
import { getWorkflowDetail } from "@/lib/queries/workflows"
import { createWorkflow } from "@/lib/workflow/create"
import { WorkflowError } from "@/lib/workflow/errors"

const Body = z.object({
  command: z.string().min(1).max(500),
  /**
   * Demonstration modes: true or "transient" injects one transient failure (retried);
   * "verification" makes the first write's postcondition fail, so the run rolls back.
   */
  simulateFailure: z.union([z.boolean(), z.enum(["transient", "verification"])]).default(false),
  /** The user's previous workflow, for follow-ups such as "export them" or "cancel the first one". Loaded on the server; must be the user's own. */
  contextWorkflowId: z
    .string()
    .regex(/^wf_[a-z0-9]{6,40}$/)
    .optional(),
})

/** Interprets a command and persists the validated plan. Nothing runs until POST /api/workflows/:id/run. */
/** Interpretation may call a model (AI_TIMEOUT_MS, default 35 s) before planning: leave room for it. */
export const maxDuration = 60

export const POST = handler("workflows:execute", async ({ request, actor, db }) => {
  const body = await readJson(request, Body)
  if (await hitRateLimit(db, `intent:${actor.id}`, 30, 60_000)) throw new ApiError(429, "rate_limited", "Too many objectives in a minute. Wait a moment and try again.")
  let interpreted: InterpretResult
  try {
    interpreted = await interpretInContext(db, actor.id, body.command, body.contextWorkflowId, request.signal)
  } catch (error) {
    if (error instanceof WorkflowError) throw error
    // Interpretation itself broke (not a model fallback): record a failed run, with a retry, instead of a bare 500.
    logEvent("error", "intent.interpret_failed", errorFields(error))
    const command = normalizeCommand(body.command)
    interpreted = { command, intent: clarification(command, "I could not map this to a supported operation."), proposedPlan: [], interpreter: "rules", fallbackReason: "The interpreter failed unexpectedly.", injection: null }
  }
  const created = await createWorkflow(db, actor, interpreted, {
    simulateFailure: body.simulateFailure === true || body.simulateFailure === "transient",
    simulateVerificationFailure: body.simulateFailure === "verification",
    now: new Date(),
  })
  const detail = await getWorkflowDetail(db, created.id)
  return json({ workflow: detail, message: created.message, denied: created.denied, discardedProposal: created.discardedProposal }, { status: 201 })
})
