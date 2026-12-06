import { ApiError, handler, json } from "@/lib/api/http"
import { RESOURCES } from "@/lib/api/resources"
import { can } from "@/lib/auth/actor"
import { ListQuerySchema } from "@/lib/queries/common"

/** GET /api/data/<resource>?query=<ListQuery JSON>: the list contract the kit's tables use. */
export const GET = handler<{ resource: string }>(null, async ({ request, actor, db, params }) => {
  const spec = RESOURCES[params.resource]
  if (!spec) throw new ApiError(404, "not_found", "Unknown resource.")
  if (!can(actor, spec.permission)) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot read ${params.resource}.`)
  const raw = new URL(request.url).searchParams.get("query")
  let parsed: unknown = {}
  try {
    parsed = raw ? JSON.parse(raw) : {}
  } catch {
    throw new ApiError(400, "invalid_arguments", "The query parameter must be JSON.")
  }
  const query = ListQuerySchema.parse(parsed)
  return json(await spec.list(db, query, actor))
})
