"use client"

import { LifeBuoyIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatRelative } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { CountStrip, DateRangeFilter, ExportButton, FilterChip, NavRemount, ResetButton, SearchBox, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { RowLink } from "@/features/modules/status-change"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { humanize, optionsOf, TICKET_PRIORITIES, TICKET_PRIORITY, TICKET_STATUS, TICKET_STATUSES } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

import { TicketSheet } from "./ticket-sheet"

const FILTERS = ["status", "priority", "customer", "from", "to"] as const

type Ticket = Resources["tickets"]

const STATUS_OPTIONS = [{ value: "unresolved", label: "Unresolved (open, in progress, waiting)" }, ...optionsOf(TICKET_STATUSES, TICKET_STATUS)]
const STRIP = ["unresolved", "resolved", "closed"] as const
const STRIP_LABELS = { unresolved: "Unresolved", resolved: "Resolved", closed: "Closed" } as const
const STRIP_TONES = { unresolved: "warning", resolved: "success", closed: "muted" } as const

export function TicketsPage() {
  return (
    <NavRemount>
      <TicketsList />
    </NavRemount>
  )
}

function TicketsList() {
  // An empty default sort lets the server order by priority, then newest.
  const list = useListState({ filters: FILTERS, defaultSort: "" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>([])

  const query = useMemo(() => (picked.onlySelected ? { ...list.query, filters: { ...list.query.filters, ids: picked.workflowIds } } : list.query), [list.query, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "tickets">("tickets", query)
  const counts = useFacetCounts("tickets", query, "status", STRIP)

  const columns = useMemo<DataColumn<Ticket>[]>(
    () => [
      { id: "number", header: "Ticket", sortId: "number", hideable: false, className: "w-28 ps-4", cell: (row) => <span className="font-mono text-xs font-medium">{row.number}</span> },
      {
        id: "subject",
        header: "Subject",
        cell: (row) => (
          // Customer-supplied text, rendered as plain text.
          <span className="flex min-w-0 max-w-96 flex-col">
            <span className="truncate font-medium">{row.subject}</span>
            <span className="truncate text-xs text-muted-foreground">{humanize(row.category)}</span>
          </span>
        ),
      },
      {
        id: "customer",
        header: "Customer",
        sortId: "customer",
        className: "w-48",
        cell: (row) => (
          <span className="flex min-w-0 flex-col">
            <RowLink href={`/customers?open=${row.customerId}`}>{row.customerName}</RowLink>
            <span className="truncate text-xs text-muted-foreground">{row.customerCompany}</span>
          </span>
        ),
      },
      { id: "priority", header: "Priority", sortId: "priority", sortDescFirst: true, className: "w-28", cell: (row) => <StatusPill map={TICKET_PRIORITY} value={row.priority} /> },
      { id: "status", header: "Status", className: "w-40", cell: (row) => <StatusPill map={TICKET_STATUS} value={row.status} /> },
      { id: "assignee", header: "Assignee", className: "w-36", cell: (row) => (row.assigneeName ? row.assigneeName : <span className="text-muted-foreground">Unassigned</span>) },
      { id: "createdAt", header: "Opened", sortId: "createdAt", sortDescFirst: true, className: "w-32", cell: (row) => <span className="text-muted-foreground">{formatRelative(row.createdAt)}</span> },
      { id: "updatedAt", header: "Updated", sortId: "updatedAt", sortDescFirst: true, className: "w-32", cell: (row) => <span className="text-muted-foreground">{formatRelative(row.updatedAt)}</span> },
    ],
    []
  )

  const filtered = list.activeFilterCount > 0
  const customerId = list.filters.customer[0]
  const customerName = customerId ? rows.data?.rows.find((row) => row.customerId === customerId)?.customerName : undefined

  return (
    <>
      <PageHeader title="Support Tickets" description="Customer issues by priority, with their status and who is handling them." actions={<ExportButton resource="tickets" ids={picked.onlySelected ? picked.workflowIds : undefined} />} />

      <SelectionBanner
        count={picked.workflowIds.length}
        onlySelected={picked.onlySelected}
        onToggleOnly={() => {
          list.setPage(1)
          picked.setOnlySelected(!picked.onlySelected)
        }}
        onDismiss={picked.dismiss}
      />

      <CountStrip
        total={rows.data?.total}
        noun={filtered ? "matching tickets" : "tickets"}
        loading={rows.isFetching}
        segments={STRIP.map((status) => ({ value: status, label: STRIP_LABELS[status], count: counts[status], active: list.filters.status.length === 1 && list.filters.status[0] === status, tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search tickets" placeholder="Number, subject or customer" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={STATUS_OPTIONS} />
        <FacetedFilter title="Priority" value={list.filters.priority} onChange={(value) => list.setFilter("priority", value)} options={optionsOf(TICKET_PRIORITIES, TICKET_PRIORITY)} />
        <DateRangeFilter idPrefix="tickets" from={list.filters.from[0] ?? ""} to={list.filters.to[0] ?? ""} onFromChange={(value) => list.setFilter("from", value ? [value] : [])} onToChange={(value) => list.setFilter("to", value ? [value] : [])} />
        {customerId && <FilterChip label={`Customer: ${customerName ?? customerId}`} onRemove={() => list.setFilter("customer", [])} />}
        {filtered && (
          <ResetButton
            onClick={() => {
              picked.setSelection([])
              list.clearFilters()
            }}
          />
        )}
        <div className="ms-auto hidden md:block">
          <ColumnMenu columns={columns} hidden={hidden} onHiddenChange={setHidden} />
        </div>
      </div>

      {rows.isError ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            label="Support tickets"
            columns={columns}
            rows={rows.data?.rows}
            getRowId={(row) => row.id}
            loading={rows.isPending}
            sort={list.sort}
            onSortChange={list.setSort}
            selection={picked.selection}
            onSelectionChange={picked.setSelection}
            hiddenColumns={hidden}
            onHiddenColumnsChange={setHidden}
            onRowClick={(row) => setOpen(row.id)}
            empty={<EmptyState icon={LifeBuoyIcon} className="border bg-card" title={filtered ? "No tickets match" : "No support tickets"} description={filtered ? "Clear the search and filters to see every ticket." : "Tickets appear here when customers contact support."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        <ExportButton resource="tickets" ids={picked.selection} size="sm" />
      </BulkActionBar>

      <TicketSheet id={open} onClose={() => setOpen(null)} />
    </>
  )
}
