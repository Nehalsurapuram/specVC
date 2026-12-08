"use client"

import { DownloadIcon, InfoIcon, PlayIcon } from "lucide-react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { downloadCsv } from "@/kit/data/csv"
import { formatNumber, formatPercent } from "@/kit/data/format"
import { StatCard } from "@/kit/ui-patterns/stat-card"
import { BASELINE_METHOD } from "@/lib/metrics/baselines"
import { efficiencyRows, efficiencyTotals, type EfficiencyInput } from "@/lib/metrics/efficiency"
import { formatDurationMs } from "@/lib/metrics/format"
import { cn } from "@/lib/utils"

export interface EfficiencyItem extends EfficiencyInput {
  command: string | null
}

const one = (value: number | null) => (value === null ? "—" : value.toFixed(1).replace(/\.0$/, ""))

export function EfficiencyTab({ items, scopeAll, allCompletedRuns }: { items: EfficiencyItem[]; scopeAll: boolean; allCompletedRuns?: number }) {
  const rows = efficiencyRows(items)
  const totals = efficiencyTotals(rows)
  const commands = new Map(items.map((item) => [item.id, item.command]))

  const exportCsv = () =>
    downloadCsv(
      "webintentos-workflow-efficiency.csv",
      ["Objective", "Manual interactions (estimate)", "Intent interactions (measured avg)", "Reduction", "Avg duration (ms)", "Backend actions (avg)", "Recovered steps", "Recovered runs", "Completed runs"],
      rows.map((row) => [
        row.title,
        row.manualActions,
        row.averageInteractions === null ? "" : row.averageInteractions.toFixed(2),
        row.reduction === null ? "" : row.reduction.toFixed(4),
        row.averageDurationMs === null ? "" : Math.round(row.averageDurationMs),
        row.averageBackendActions === null ? "" : row.averageBackendActions.toFixed(2),
        row.recoveredSteps,
        row.recoveredRuns,
        row.completedRuns,
      ])
    )

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <InfoIcon />
        <AlertTitle>Where these numbers come from</AlertTitle>
        <AlertDescription>
          <p>
            <strong className="font-medium text-foreground">Manual interactions are estimates:</strong> {BASELINE_METHOD}{" "}
            <strong className="font-medium text-foreground">Everything else is measured</strong> from completed runs in the workflow history ({scopeAll ? "all users" : "your runs"}): intent interactions count the command plus each approval decision, retry and resume recorded for the run; backend actions count every tool execution, retries included; recovered failures count steps that failed and then completed on retry, and runs finished after a user retry. Manual task time is not measured, so no time saving is claimed.
          </p>
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Reduction in user interactions" value={totals.reduction === null ? "—" : formatPercent(totals.reduction)} hint={totals.completedRuns ? `${formatNumber(totals.intentInteractions)} measured vs ${formatNumber(totals.manualInteractions)} by hand, across ${formatNumber(totals.completedRuns)} runs` : "No completed runs yet"} />
        <StatCard
          label="Completed runs measured"
          value={formatNumber(totals.completedRuns)}
          hint={
            allCompletedRuns === undefined
              ? `${formatNumber(totals.measuredObjectives)} of ${formatNumber(rows.length)} objectives have runs`
              : `Of ${formatNumber(allCompletedRuns)} completed runs in Execution History. Only runs of the ${formatNumber(rows.length)} listed objectives have a manual baseline to compare with; the other ${formatNumber(Math.max(allCompletedRuns - totals.completedRuns, 0))} (other objectives, follow-ups) are not measured here.`
          }
        />
        <StatCard label="Average execution time" value={formatDurationMs(totals.averageDurationMs) ?? "—"} hint="Start to finish, run-weighted" />
        <StatCard label="Backend actions" value={formatNumber(totals.backendActions)} hint="Tool executions in measured runs, retries included" />
        <StatCard label="Recovered failures" value={formatNumber(totals.recoveredSteps + totals.recoveredRuns)} hint={`${formatNumber(totals.recoveredSteps)} by automatic retry, ${formatNumber(totals.recoveredRuns)} after a user retry`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Manual navigation vs intent, by objective</CardTitle>
          <CardDescription>Averages per completed run. Objectives without a completed run show no measured figures.</CardDescription>
          <CardAction>
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <DownloadIcon data-icon="inline-start" />
              CSV
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <caption className="sr-only">Workflow efficiency by objective</caption>
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th scope="col" className="py-2 text-start font-medium">
                  Objective
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Manual
                  <span className="block font-normal">estimate</span>
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Intent
                  <span className="block font-normal">measured</span>
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Reduction
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Duration
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Backend
                  <span className="block font-normal">actions</span>
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Recovered
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  Runs
                </th>
                <th scope="col" className="py-2">
                  <span className="sr-only">Run</span>
                </th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {rows.map((row) => {
                const command = commands.get(row.id)
                const measured = row.completedRuns > 0
                return (
                  <tr key={row.id} className="border-b last:border-b-0">
                    <th scope="row" className="py-2.5 pe-3 text-start font-sans font-medium">
                      {row.title}
                    </th>
                    <td className="py-2.5 text-end">{row.manualActions}</td>
                    <td className={cn("py-2.5 text-end", !measured && "text-muted-foreground")}>{measured ? one(row.averageInteractions) : "—"}</td>
                    <td className={cn("py-2.5 text-end", row.reduction !== null && row.reduction > 0 ? "text-success" : "text-muted-foreground")}>{row.reduction === null ? "—" : formatPercent(row.reduction)}</td>
                    <td className="py-2.5 text-end">{measured ? (formatDurationMs(row.averageDurationMs) ?? "—") : "—"}</td>
                    <td className="py-2.5 text-end">{measured ? one(row.averageBackendActions) : "—"}</td>
                    <td className="py-2.5 text-end">{row.recoveredSteps + row.recoveredRuns}</td>
                    <td className="py-2.5 text-end">{row.completedRuns}</td>
                    <td className="py-2.5 ps-3 text-end font-sans">
                      {command && (
                        <Button size="xs" variant="ghost" render={<Link href={`/studio?prompt=${encodeURIComponent(command)}`} />} nativeButton={false}>
                          <PlayIcon data-icon="inline-start" />
                          Run
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
