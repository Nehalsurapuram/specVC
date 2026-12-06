import { handler, json } from "@/lib/api/http"
import { rollbackWorkflow } from "@/lib/workflow/engine"

export const POST = handler<{ id: string }>("workflows:execute", async ({ actor, db, params }) => json(await rollbackWorkflow(db, actor, params.id)))
