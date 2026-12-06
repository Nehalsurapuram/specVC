import { handler, json } from "@/lib/api/http"
import { cancelWorkflow } from "@/lib/workflow/engine"

export const POST = handler<{ id: string }>("workflows:execute", async ({ actor, db, params }) => json(await cancelWorkflow(db, actor, params.id)))
