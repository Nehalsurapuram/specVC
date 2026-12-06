import { z } from "zod"

import { ApiError, handler, json, readJson } from "@/lib/api/http"
import { hitRateLimit } from "@/lib/auth/rate-limit"
import { interpret } from "@/lib/intent/interpret"
import { getWorkflowDetail } from "@/lib/queries/workflows"
import { createWorkflow } from "@/lib/workflow/create"

const Body = z.object({
  command: z.string().min(1).max(500),
  simulateFailure: z.boolean().default(false),
})

/** Interprets a command and persists the validated plan. Nothing runs until POST /api/workflows/:id/run. */
export const POST = handler("workflows:execute", async ({ request, actor, db }) => {
  const body = await readJson(request, Body)
  if (hitRateLimit(`intent:${actor.id}`, 30, 60_000)) throw new ApiError(429, "rate_limited", "Too many objectives in a minute. Wait a moment and try again.")
  const interpreted = await interpret(body.command, request.signal)
  const created = await createWorkflow(db, actor, interpreted, { simulateFailure: body.simulateFailure, now: new Date() })
  const detail = await getWorkflowDetail(db, created.id)
  return json({ workflow: detail, message: created.message, denied: created.denied, discardedProposal: created.discardedProposal }, { status: 201 })
})
