import { ApiError, handler } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { can } from "@/lib/auth/actor"
import { csvCell } from "@/lib/queries/exports"
import { getReport, reportCsvRows, reportFilename, reportProblems } from "@/lib/queries/reports"

/**
 * CSV download of one saved report (/api/export/report?id=rpt_…). Needs
 * data:export and reports:read; a report whose stored totals do not add up is
 * refused rather than exported. Every download is audited.
 */
export const GET = handler("data:export", async ({ request, actor, db }) => {
  if (!can(actor, "reports:read")) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot read reports.`)
  const id = new URL(request.url).searchParams.get("id") ?? ""
  if (!/^[a-z]{2,5}_[a-z0-9]{3,32}$/.test(id)) throw new ApiError(400, "invalid_arguments", "Give the report id, for example ?id=rpt_abc123.")
  const report = await getReport(db, id)
  if (!report) throw new ApiError(404, "not_found", "No saved report with that id.")
  const problems = reportProblems(report.data)
  if (problems.length) throw new ApiError(409, "verification_failed", `This report cannot be exported: ${problems.join(" ")}`)
  const started = Date.now()
  const rows = reportCsvRows(report)
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n"
  await writeAudit(db, { actor, source: "ui", action: "data.exported", tool: "exportReportCSV", status: "success", permissionDecision: "allowed", params: { resource: "reports", id }, newState: { rows: rows.length - 1 }, durationMs: Date.now() - started })
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${reportFilename(report)}"`,
      "cache-control": "no-store",
      "x-total-count": String(rows.length - 1),
    },
  })
})
