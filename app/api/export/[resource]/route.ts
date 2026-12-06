import { ApiError, handler } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { can } from "@/lib/auth/actor"
import { buildCsv, EXPORTS, type ExportResource } from "@/lib/queries/exports"

/** CSV download with the page's filters. Needs data:export plus read access to the module; every export is audited. */
export const GET = handler<{ resource: string }>("data:export", async ({ request, actor, db, params }) => {
  if (!(params.resource in EXPORTS)) throw new ApiError(404, "not_found", "Unknown export.")
  const resource = params.resource as ExportResource
  if (!can(actor, EXPORTS[resource].permission)) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot read ${resource}.`)
  const filters = Object.fromEntries([...new URL(request.url).searchParams.entries()].filter(([key, value]) => /^[a-zA-Z]{1,20}$/.test(key) && value.length <= 600))
  const started = Date.now()
  const { csv, rows, total } = await buildCsv(db, resource, filters)
  await writeAudit(db, { actor, source: "ui", action: "data.exported", tool: "exportCSV", status: "success", permissionDecision: "allowed", params: { resource, filters }, newState: { rows, total }, durationMs: Date.now() - started })
  const filename = `${resource}-${new Date().toISOString().slice(0, 10)}.csv`
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
      "x-total-count": String(total),
    },
  })
})
