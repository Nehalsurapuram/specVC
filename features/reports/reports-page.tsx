"use client"

import { ChevronDownIcon, FileBarChartIcon } from "lucide-react"
import { parseAsString, useQueryState } from "nuqs"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { formatRelative } from "@/kit/data/format"
import { useKitMutation, useList, useRecord } from "@/kit/data/hooks"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { NavRemount } from "@/features/modules/list-parts"
import { SheetError } from "@/features/modules/record-sheet"
import type { ActionResult } from "@/features/modules/types"
import { useCan } from "@/features/session/session-context"
import { adapter, type Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { asSalesReport, ReportView } from "./report-view"

const LIST_SIZE = 50

type Period = "this_month" | "last_month"

interface GenerateOutput {
  reportId: string
  title: string
  summary: string
}

export function ReportsPage() {
  return (
    <NavRemount>
      <Reports />
    </NavRemount>
  )
}

function Reports() {
  const [param, setParam] = useQueryState("report", parseAsString)
  const can = useCan()
  const reports = useList<Resources, "reports">("reports", { page: 1, pageSize: LIST_SIZE })
  const rows = reports.data?.rows ?? []
  const selectedId = param ?? rows[0]?.id ?? null
  const fromList = rows.find((row) => row.id === selectedId)
  // A report outside the latest page (an older link) is fetched on its own.
  const single = useRecord<Resources, "reports">("reports", fromList || !param ? null : param)
  const report = fromList ?? single.data

  const generate = useKitMutation((period: Period) => adapter.action<ActionResult<GenerateOutput>>("reports", "generate", { period }).then((result) => result.output), {
    success: (output) => ({ title: "Report generated", description: output.title }),
    error: "Could not generate the report",
    invalidate: ["reports"],
  })
  const run = (period: Period) => generate.mutate(period, { onSuccess: (output) => void setParam(output.reportId) })

  const menu = can("reports:generate") ? <GenerateMenu pending={generate.isPending} onGenerate={run} /> : null

  return (
    <>
      <PageHeader title="Reports" description="Saved sales reports. Every figure is computed from stored orders and transactions when the report is generated." actions={menu} />

      {reports.isError ? (
        <ErrorState error={reports.error} onRetry={() => reports.refetch()} />
      ) : reports.isPending ? (
        <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <Skeleton className="h-80 rounded-2xl" />
          <Skeleton className="h-[32rem] rounded-2xl" />
        </div>
      ) : rows.length === 0 && !param ? (
        <EmptyState
          icon={FileBarChartIcon}
          className="border bg-card"
          title="No reports yet"
          description={
            can("reports:generate")
              ? "Reports are created with the Generate report button, or by an intent such as “Generate a monthly sales report”. They are saved here for everyone with access to Reports."
              : "Reports are created by managers and admins with the Generate report button, or by an intent such as “Generate a monthly sales report”. Ask one of them to generate one."
          }
          action={menu}
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <nav aria-label="Saved reports" className="flex flex-col gap-1 rounded-2xl bg-card p-2 shadow-(--surface-shadow) lg:sticky lg:top-4">
            <span className="px-2 pt-1 pb-2 text-xs font-medium text-muted-foreground">
              {reports.data && reports.data.total > LIST_SIZE ? `Latest ${LIST_SIZE} of ${reports.data.total}` : `${rows.length} saved ${rows.length === 1 ? "report" : "reports"}`}
            </span>
            {rows.map((row) => {
              const data = asSalesReport(row.data)
              const active = row.id === selectedId
              return (
                <button
                  key={row.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => void setParam(row.id)}
                  className={cn("flex flex-col gap-0.5 rounded-lg px-2.5 py-2 text-start text-sm transition-colors hover:bg-muted", active && "bg-muted")}
                >
                  <span className="line-clamp-2 font-medium">{data ? data.period.label : row.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {data?.partial ? "Month to date · " : ""}
                    {formatRelative(row.createdAt)} · {row.createdByName}
                  </span>
                </button>
              )
            })}
          </nav>
          <div className="min-w-0">
            {report ? (
              <ReportView key={report.id} report={report} canExport={can("data:export")} />
            ) : single.isError ? (
              <SheetError error={single.error} onRetry={() => single.refetch()} />
            ) : (
              <Skeleton className="h-[32rem] rounded-2xl" />
            )}
          </div>
        </div>
      )}
    </>
  )
}

function GenerateMenu({ pending, onGenerate }: { pending: boolean; onGenerate: (period: Period) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button disabled={pending} />}>
        {pending ? <Spinner data-icon="inline-start" /> : <FileBarChartIcon data-icon="inline-start" />}
        {pending ? "Generating…" : "Generate report"}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Monthly sales report</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => onGenerate("this_month")}>This month (to date)</DropdownMenuItem>
          <DropdownMenuItem onClick={() => onGenerate("last_month")}>Last month</DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
