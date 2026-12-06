import { z } from "zod"

import { ApiError, handler, json, readJson } from "@/lib/api/http"
import { runToolDirect } from "@/lib/tools/run-direct"

/**
 * Module actions that are not plain record updates. Each one maps to a
 * registered tool, so it gets the same permission checks, confirmation rule,
 * verification and audit record as a workflow step.
 */
const ACTIONS: Record<string, { tool: string; body: z.ZodType }> = {
  "inventory.restock": { tool: "createRestockTask", body: z.object({ productIds: z.array(z.string()).min(1).max(50), quantities: z.record(z.string(), z.number()).optional(), priority: z.string().optional(), confirmed: z.boolean().optional() }) },
  "reports.generate": { tool: "generateReport", body: z.object({ period: z.enum(["this_month", "last_month"]) }) },
}

export const POST = handler<{ resource: string; name: string }>(null, async ({ request, actor, db, params }) => {
  const action = ACTIONS[`${params.resource}.${params.name}`]
  if (!action) throw new ApiError(404, "not_found", "Unknown action.")
  const body = (await readJson(request, action.body)) as Record<string, unknown>
  const { confirmed, ...input } = body
  const result = await runToolDirect(db, actor, action.tool, input, { confirmed: confirmed === true })
  return json({ output: result.output, summary: result.effects.summary, verification: result.verification })
})
