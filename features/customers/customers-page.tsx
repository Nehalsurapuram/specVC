"use client"

import { UsersIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { PersonAvatar } from "@/components/chronicle/person-avatar"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatMoney, formatNumber, formatRelative } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { CountStrip, ExportButton, NavRemount, ResetButton, SearchBox, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { RowLink } from "@/features/modules/status-change"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { CUSTOMER_SEGMENT, CUSTOMER_SEGMENTS, CUSTOMER_STATUS, CUSTOMER_STATUSES, metaOf, optionsOf } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

import { CustomerSheet } from "./customer-sheet"

const FILTERS = ["segment", "status", "tickets"] as const

type Customer = Resources["customers"]

const STRIP_TONES = { active: "success", at_risk: "warning", churned: "muted" } as const

export function CustomersPage() {
  return (
    <NavRemount>
      <CustomersList />
    </NavRemount>
  )
}

function CustomersList() {
  const list = useListState({ filters: FILTERS, defaultSort: "-openTickets" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>([])

  const query = useMemo(() => (picked.onlySelected ? { ...list.query, filters: { ...list.query.filters, ids: picked.workflowIds } } : list.query), [list.query, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "customers">("customers", query)
  const counts = useFacetCounts("customers", query, "status", CUSTOMER_STATUSES)

  const columns = useMemo<DataColumn<Customer>[]>(
    () => [
      {
        id: "name",
        header: "Customer",
        sortId: "name",
        hideable: false,
        cell: (row) => (
          <div className="flex min-w-0 items-center gap-3">
            <PersonAvatar name={row.name} customer />
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{row.name}</span>
              <span className="truncate text-xs text-muted-foreground">{row.company}</span>
            </div>
          </div>
        ),
      },
      {
        id: "segment",
        header: "Segment",
        className: "w-32",
        cell: (row) => (
          <Badge variant="outline" className="font-normal">
            {metaOf(CUSTOMER_SEGMENT, row.segment).label}
          </Badge>
        ),
      },
      { id: "status", header: "Status", className: "w-28", cell: (row) => <StatusPill map={CUSTOMER_STATUS} value={row.status} /> },
      {
        id: "openTickets",
        header: "Open tickets",
        sortId: "openTickets",
        sortDescFirst: true,
        className: "w-32 text-end",
        cell: (row) =>
          row.openTickets > 0 ? (
            <RowLink href={`/tickets?customer=${row.id}&status=unresolved`} className="font-mono font-medium text-warning-foreground tabular-nums dark:text-warning">
              {formatNumber(row.openTickets)}
            </RowLink>
          ) : (
            <span className="font-mono text-muted-foreground tabular-nums">0</span>
          ),
      },
      { id: "orders", header: "Orders", sortId: "orders", sortDescFirst: true, className: "w-24 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatNumber(row.orderCount)}</span> },
      { id: "lifetimeValue", header: "Lifetime value", sortId: "lifetimeValue", sortDescFirst: true, className: "w-36 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatMoney(row.lifetimeValueCents)}</span> },
      {
        id: "lastOrderAt",
        header: "Last order",
        className: "w-32",
        cell: (row) => <span className="text-muted-foreground">{row.lastOrderAt ? formatRelative(row.lastOrderAt) : "Never"}</span>,
      },
      { id: "location", header: "Location", className: "w-40", cell: (row) => <span className="text-muted-foreground">{`${row.city}, ${row.country}`}</span> },
    ],
    []
  )

  const filtered = list.activeFilterCount > 0
  const unresolved = list.filters.tickets.includes("unresolved")

  return (
    <>
      <PageHeader title="Customers" description="Accounts, their orders and lifetime value, and the support tickets still open for them." actions={<ExportButton resource="customers" ids={picked.onlySelected ? picked.workflowIds : undefined} />} />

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
        noun={filtered ? "matching customers" : "customers"}
        loading={rows.isFetching}
        segments={CUSTOMER_STATUSES.map((status) => ({ value: status, label: CUSTOMER_STATUS[status].label, count: counts[status], active: list.filters.status.includes(status), tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search customers" placeholder="Name, email or company" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Segment" value={list.filters.segment} onChange={(value) => list.setFilter("segment", value)} options={optionsOf(CUSTOMER_SEGMENTS, CUSTOMER_SEGMENT)} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(CUSTOMER_STATUSES, CUSTOMER_STATUS)} />
        <div className="flex h-7 items-center gap-2 rounded-lg border border-dashed px-2.5">
          <Switch id="customers-unresolved" size="sm" checked={unresolved} onCheckedChange={(checked) => list.setFilter("tickets", checked ? ["unresolved"] : [])} />
          <Label htmlFor="customers-unresolved" className="text-xs font-medium">
            Unresolved tickets
          </Label>
        </div>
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
            label="Customers"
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
            empty={<EmptyState icon={UsersIcon} className="border bg-card" title={filtered ? "No customers match" : "No customers yet"} description={filtered ? "Clear the search and filters to see every customer." : "Customers appear here when they place their first order."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        <ExportButton resource="customers" ids={picked.selection} size="sm" />
      </BulkActionBar>

      <CustomerSheet id={open} onClose={() => setOpen(null)} />
    </>
  )
}
