"use client"

import { LockIcon, ScrollTextIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatDate } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { formatDuration } from "@/features/history/format"
import { CONFIRMATION_STATUS, PERMISSION_DECISION } from "@/features/history/vocab"
import { CountStrip, DateRangeFilter, FilterChip, NavRemount, ResetButton, SearchBox, StatusPill } from "@/features/modules/list-parts"
import { RowLink } from "@/features/modules/status-change"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { optionsOf } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

import { AuditEntrySheet, type AuditEntry } from "./entry-sheet"
import { AUDIT_SOURCE, AUDIT_SOURCES, AUDIT_STATUS, AUDIT_STATUSES, KNOWN_ACTIONS } from "./vocab"

/** Same keys as AUDIT_FILTERS on the server (lib/queries/workflows.ts). */
const FILTERS = ["status", "action", "user", "workflow", "source", "from", "to"] as const

const STRIP_TONES = { success: "success", failure: "danger", denied: "danger", pending: "warning", cancelled: "muted" } as const

export function AuditPage() {
  return (
    <NavRemount>
      <AuditList />
    </NavRemount>
  )
}

function AuditList() {
  // The server always orders by newest first; there is no sort parameter to offer.
  const list = useListState({ filters: FILTERS, defaultSort: "" })
  const [selected, setSelected] = useState<AuditEntry | null>(null)
  const [hidden, setHidden] = useState<string[]>([])

  const rows = useList<Resources, "audit">("audit", list.query)
  const counts = useFacetCounts("audit", list.query, "status", AUDIT_STATUSES)

  const setFilter = list.setFilter
  const columns = useMemo<DataColumn<AuditEntry>[]>(
    () => [
      {
        id: "time",
        header: "Time",
        hideable: false,
        className: "w-36",
        cell: (row) => (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              setSelected(row)
            }}
            className="flex flex-col text-start underline-offset-4 hover:underline"
          >
            {/* The accessible name starts with the visible date and time (WCAG 2.5.3), then says what the button does. */}
            <span>{formatDate(row.createdAt)}</span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatDate(row.createdAt, "time")}</span>
            <span className="sr-only">{`, open audit entry ${String(row.id)}: ${row.action}`}</span>
          </button>
        ),
      },
      {
        id: "user",
        header: "User",
        className: "w-40",
        cell: (row) =>
          row.userId ? (
            <span className="flex min-w-0 flex-col">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setFilter("user", [row.userId!])
                }}
                className="truncate text-start underline-offset-4 hover:underline"
                title="Show only this user's entries"
              >
                {row.userName ?? row.userId}
              </button>
              {row.userRole && <span className="text-xs text-muted-foreground capitalize">{row.userRole}</span>}
            </span>
          ) : (
            <span className="text-muted-foreground">System</span>
          ),
      },
      { id: "source", header: "Source", className: "w-24", cell: (row) => <StatusPill map={AUDIT_SOURCE} value={row.source} /> },
      { id: "action", header: "Action", hideable: false, cell: (row) => <span className="font-mono text-xs">{row.action}</span> },
      { id: "tool", header: "Tool", className: "w-36", cell: (row) => (row.tool ? <span className="font-mono text-xs">{row.tool}</span> : <span className="text-muted-foreground">—</span>) },
      { id: "status", header: "Status", className: "w-28", cell: (row) => <StatusPill map={AUDIT_STATUS} value={row.status} /> },
      { id: "permission", header: "Permission", className: "w-32", cell: (row) => <StatusPill map={PERMISSION_DECISION} value={row.permissionDecision} /> },
      { id: "confirmation", header: "Confirmation", className: "w-32", cell: (row) => <StatusPill map={CONFIRMATION_STATUS} value={row.confirmationStatus} /> },
      {
        id: "workflow",
        header: "Workflow",
        className: "w-36",
        cell: (row) =>
          row.workflowId ? (
            <RowLink href={`/history?run=${encodeURIComponent(row.workflowId)}`} className="block max-w-36 font-mono text-xs">
              {row.workflowId}
            </RowLink>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: "duration",
        header: "Duration",
        className: "w-24 text-end",
        cell: (row) => <span className="font-mono tabular-nums">{formatDuration(row.durationMs) ?? <span className="text-muted-foreground">—</span>}</span>,
      },
    ],
    [setFilter]
  )

  const filtered = list.activeFilterCount > 0
  const userId = list.filters.user[0]
  const userName = userId ? rows.data?.rows.find((row) => row.userId === userId)?.userName : undefined
  const workflowId = list.filters.workflow[0]

  // Keep any action from the address selectable even when it is not in the known list.
  const actionOptions = useMemo(() => {
    const values = [...new Set<string>([...KNOWN_ACTIONS, ...list.filters.action])]
    return values.map((value) => ({ value, label: value }))
  }, [list.filters.action])

  return (
    <>
      <PageHeader
        title="Audit Logs"
        description="An append-only trail of every intent, tool call, permission decision and change."
        meta={
          <StatusBadge tone="muted">
            <LockIcon className="size-3" aria-hidden />
            Append-only
          </StatusBadge>
        }
      />

      <p className="text-sm text-muted-foreground">Entries cannot be edited or deleted: a database trigger rejects any update or delete on the audit table.</p>

      <CountStrip
        total={rows.data?.total}
        noun={filtered ? "matching entries" : "entries"}
        loading={rows.isFetching}
        segments={AUDIT_STATUSES.map((status) => ({ value: status, label: AUDIT_STATUS[status].label, count: counts[status], active: list.filters.status.length === 1 && list.filters.status[0] === status, tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search audit entries" placeholder="Action, tool, command or run id" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(AUDIT_STATUSES, AUDIT_STATUS)} />
        <FacetedFilter title="Action" value={list.filters.action} onChange={(value) => list.setFilter("action", value)} options={actionOptions} searchable />
        <FacetedFilter title="Source" value={list.filters.source} onChange={(value) => list.setFilter("source", value)} options={optionsOf(AUDIT_SOURCES, AUDIT_SOURCE)} />
        <DateRangeFilter idPrefix="audit" from={list.filters.from[0] ?? ""} to={list.filters.to[0] ?? ""} onFromChange={(value) => list.setFilter("from", value ? [value] : [])} onToChange={(value) => list.setFilter("to", value ? [value] : [])} />
        {workflowId && <FilterChip label={`Run: ${workflowId}`} onRemove={() => list.setFilter("workflow", [])} />}
        {userId && <FilterChip label={`User: ${userName ?? userId}`} onRemove={() => list.setFilter("user", [])} />}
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
            label="Audit entries"
            columns={columns}
            rows={rows.data?.rows}
            getRowId={(row) => String(row.id)}
            loading={rows.isPending}
            sort={list.sort}
            onSortChange={list.setSort}
            hiddenColumns={hidden}
            onHiddenColumnsChange={setHidden}
            onRowClick={setSelected}
            empty={<EmptyState icon={ScrollTextIcon} className="border bg-card" title={filtered ? "No entries match" : "No audit entries yet"} description={filtered ? "Change the dates, or clear the search and filters." : "Entries are written as workflows run and records change."} />}
          />
          {rows.data && rows.data.total > 0 && <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} />}
        </div>
      )}

      <AuditEntrySheet entry={selected} onClose={() => setSelected(null)} />
    </>
  )
}
