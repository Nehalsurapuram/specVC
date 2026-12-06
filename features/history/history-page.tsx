"use client"

import { HistoryIcon, RepeatIcon, SparklesIcon } from "lucide-react"
import Link from "next/link"
import { parseAsString, useQueryState } from "nuqs"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatDate, formatNumber } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { CountStrip, DateRangeFilter, NavRemount, ResetButton, SearchBox, StatusPill } from "@/features/modules/list-parts"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { optionsOf } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { formatDuration } from "./format"
import { RunSheet } from "./run-sheet"
import { RUN_STATUS, WORKFLOW_STATUSES } from "./vocab"

const FILTERS = ["status", "from", "to"] as const

type Run = Resources["workflows"]

/** The strip shows exact totals (one-row pages from the server) for the outcomes people look for most. */
const STRIP = [
  { value: "completed", tone: "success" },
  { value: "failed", tone: "danger" },
  { value: "denied", tone: "danger" },
  { value: "awaiting_approval", tone: "warning" },
] as const
const STRIP_VALUES = STRIP.map((segment) => segment.value)

export function HistoryPage() {
  return (
    <NavRemount>
      <HistoryList />
    </NavRemount>
  )
}

function HistoryList() {
  const list = useListState({ filters: FILTERS, defaultSort: "-createdAt" })
  const [run, setRun] = useQueryState("run", parseAsString)
  const can = useCan()
  const seesEveryone = can("workflows:read_all")
  const [hidden, setHidden] = useState<string[]>([])

  const rows = useList<Resources, "workflows">("workflows", list.query)
  const counts = useFacetCounts("workflows", list.query, "status", STRIP_VALUES)

  const columns = useMemo<DataColumn<Run>[]>(
    () => [
      {
        id: "command",
        header: "Command",
        hideable: false,
        cell: (row) => (
          <span className="flex min-w-0 max-w-96 flex-col">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                void setRun(row.id)
              }}
              className="truncate text-start font-medium underline-offset-4 hover:underline"
            >
              {row.command}
            </button>
            <span className="truncate font-mono text-xs text-muted-foreground">{row.id}</span>
          </span>
        ),
      },
      ...(seesEveryone
        ? [
            {
              id: "user",
              header: "User",
              className: "w-40",
              cell: (row: Run) => (
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{row.userName}</span>
                  <span className="text-xs text-muted-foreground capitalize">{row.userRole}</span>
                </span>
              ),
            } satisfies DataColumn<Run>,
          ]
        : []),
      { id: "status", header: "Status", sortId: "status", className: "w-40", cell: (row) => <StatusPill map={RUN_STATUS} value={row.status} /> },
      {
        id: "steps",
        header: "Steps",
        className: "w-24 text-end",
        cell: (row) => (
          <span className="font-mono tabular-nums" aria-label={`${row.completedSteps} of ${row.steps} steps completed`}>
            {formatNumber(row.completedSteps)}/{formatNumber(row.steps)}
          </span>
        ),
      },
      {
        id: "retries",
        header: "Retries",
        className: "w-20 text-end",
        cell: (row) => (
          <span className={cn("inline-flex items-center gap-1 font-mono tabular-nums", row.retries > 0 ? "text-warning-foreground dark:text-warning" : "text-muted-foreground")}>
            {row.retries > 0 && <RepeatIcon className="size-3" aria-hidden />}
            {formatNumber(row.retries)}
          </span>
        ),
      },
      { id: "interpreter", header: "Interpreter", className: "w-32", cell: (row) => <span className="font-mono text-xs text-muted-foreground">{row.interpreter}</span> },
      {
        id: "duration",
        header: "Duration",
        sortId: "durationMs",
        sortDescFirst: true,
        className: "w-24 text-end",
        cell: (row) => <span className="font-mono tabular-nums">{formatDuration(row.durationMs) ?? <span className="text-muted-foreground">—</span>}</span>,
      },
      {
        id: "createdAt",
        header: "Started",
        sortId: "createdAt",
        sortDescFirst: true,
        className: "w-36",
        cell: (row) => (
          <span className="flex flex-col">
            <span>{formatDate(row.startedAt ?? row.createdAt)}</span>
            <span className="text-xs text-muted-foreground">{formatDate(row.startedAt ?? row.createdAt, "time")}</span>
          </span>
        ),
      },
    ],
    [seesEveryone, setRun]
  )

  const filtered = list.activeFilterCount > 0

  return (
    <>
      <PageHeader
        title="Execution History"
        description={seesEveryone ? "Every workflow run, with its steps, retries, confirmations and log." : "Your workflow runs, with their steps, retries, confirmations and log."}
        actions={
          <Button render={<Link href="/studio" />} nativeButton={false}>
            <SparklesIcon data-icon="inline-start" />
            New objective
          </Button>
        }
      />

      <CountStrip
        total={rows.data?.total}
        noun={filtered ? "matching runs" : "runs"}
        loading={rows.isFetching}
        segments={STRIP.map((segment) => ({ value: segment.value, label: RUN_STATUS[segment.value]!.label, count: counts[segment.value], active: list.filters.status.length === 1 && list.filters.status[0] === segment.value, tone: segment.tone }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search runs" placeholder="Command or run id" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(WORKFLOW_STATUSES, RUN_STATUS)} />
        <DateRangeFilter idPrefix="history" from={list.filters.from[0] ?? ""} to={list.filters.to[0] ?? ""} onFromChange={(value) => list.setFilter("from", value ? [value] : [])} onToChange={(value) => list.setFilter("to", value ? [value] : [])} />
        {filtered && <ResetButton onClick={list.clearFilters} />}
        <div className="ms-auto hidden md:block">
          <ColumnMenu columns={columns} hidden={hidden} onHiddenChange={setHidden} />
        </div>
      </div>

      {rows.isError ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            label="Workflow runs"
            columns={columns}
            rows={rows.data?.rows}
            getRowId={(row) => row.id}
            loading={rows.isPending}
            sort={list.sort}
            onSortChange={list.setSort}
            hiddenColumns={hidden}
            onHiddenColumnsChange={setHidden}
            onRowClick={(row) => void setRun(row.id)}
            empty={
              <EmptyState
                icon={HistoryIcon}
                className="border bg-card"
                title={filtered ? "No runs match" : "No workflow runs yet"}
                description={filtered ? "Change the dates, or clear the search and filters." : "Runs appear here once an objective is planned in the Intent Studio."}
              />
            }
          />
          {rows.data && rows.data.total > 0 && <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} />}
        </div>
      )}

      <RunSheet id={run} onClose={() => void setRun(null)} />
    </>
  )
}
