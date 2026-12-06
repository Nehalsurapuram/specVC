import { z } from "zod"

import { handler, json, readJson } from "@/lib/api/http"
import { decideConfirmation } from "@/lib/workflow/engine"

const Body = z.object({ decision: z.enum(["approved", "rejected"]) })

/** Records the user's explicit decision on a sensitive step. The step's own permissions are checked again when it runs. */
export const POST = handler<{ id: string; confirmationId: string }>("workflows:execute", async ({ request, actor, db, params }) => {
  const { decision } = await readJson(request, Body)
  return json(await decideConfirmation(db, actor, params.id, params.confirmationId, decision))
})
