import { handler, json } from "@/lib/api/http"
import { retryWorkflow } from "@/lib/workflow/engine"

export const POST = handler<{ id: string }>("workflows:execute", async ({ actor, db, params }) => json(await retryWorkflow(db, actor, params.id)))
