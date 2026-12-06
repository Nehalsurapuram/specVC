import { ApiError, handler, json, readJson } from "@/lib/api/http"
import { RESOURCES } from "@/lib/api/resources"
import { can } from "@/lib/auth/actor"
import { z } from "zod"

const Id = z.string().regex(/^[A-Za-z0-9_-]{3,40}$/)

export const GET = handler<{ resource: string; id: string }>(null, async ({ actor, db, params }) => {
  const spec = RESOURCES[params.resource]
  if (!spec) throw new ApiError(404, "not_found", "Unknown resource.")
  if (!can(actor, spec.permission)) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot read ${params.resource}.`)
  const record = await spec.get(db, Id.parse(params.id), actor)
  if (!record) throw new ApiError(404, "not_found", "No such record.")
  return json(record)
})

/** PATCH runs the module's registered write (with permission checks, preconditions, verification and audit). */
export const PATCH = handler<{ resource: string; id: string }>(null, async ({ request, actor, db, params }) => {
  const spec = RESOURCES[params.resource]
  if (!spec?.update) throw new ApiError(405, "not_allowed", "This resource cannot be changed here.")
  if (!can(actor, spec.permission)) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot read ${params.resource}.`)
  const body = await readJson(request, z.record(z.string(), z.unknown()))
  return json(await spec.update(db, actor, Id.parse(params.id), body))
})
