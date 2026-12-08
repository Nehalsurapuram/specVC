import { handler, json } from "@/lib/api/http"
import { getWorkflowDetail } from "@/lib/queries/workflows"
import { WorkflowError } from "@/lib/workflow/errors"
import { expireStaleApprovals } from "@/lib/workflow/expiry"

export const GET = handler<{ id: string }>("workflows:execute", async ({ actor, db, params }) => {
  await expireStaleApprovals(db, new Date(), { workflowId: params.id })
  const detail = await getWorkflowDetail(db, params.id)
  if (!detail || (detail.userId !== actor.id && !actor.permissions.has("workflows:read_all"))) throw new WorkflowError("not_found", "Workflow not found.")
  return json({ workflow: detail })
})
