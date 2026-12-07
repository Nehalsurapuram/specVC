import { z } from "zod"

import { handler, json, readJson } from "@/lib/api/http"
import { getWorkflowDetail } from "@/lib/queries/workflows"
import { answerClarification } from "@/lib/workflow/create"

const Body = z
  .object({
    /** The value of one of the offered options. */
    value: z.string().min(1).max(80).optional(),
    /** Or a free-text answer. */
    text: z.string().min(1).max(300).optional(),
  })
  .refine((body) => body.value || body.text, "Choose an option or type an answer.")

/** Answers a workflow's clarification question; the same workflow is re-planned (or asks again). Nothing runs here. */
export const POST = handler<{ id: string }>("workflows:execute", async ({ request, actor, db, params }) => {
  const body = await readJson(request, Body)
  const result = await answerClarification(db, actor, params.id, body, { now: new Date(), signal: request.signal })
  const detail = await getWorkflowDetail(db, params.id)
  return json({ workflow: detail, message: result.message, denied: result.denied })
})
