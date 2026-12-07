"use client"

import { ShoppingCartIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatDate, formatMoney, formatNumber } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { CountStrip, DateRangeFilter, ExportButton, FilterChip, NavRemount, ResetButton, SearchBox, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { RowLink } from "@/features/modules/status-change"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { metaOf, optionsOf, ORDER_CHANNEL, ORDER_CHANNELS, ORDER_STATUS, ORDER_STATUSES } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

import { OrderSheet } from "./order-sheet"

const FILTERS = ["status", "channel", "from", "to", "customer"] as const

type Order = Resources["orders"]

const STRIP_TONES = { pending: "warning", processing: "info", shipped: "info", delivered: "success", cancelled: "muted", failed: "danger" } as const

export function OrdersPage() {
  return (
    <NavRemount>
      <OrdersList />
    </NavRemount>
  )
}

function OrdersList() {
  const list = useListState({ filters: FILTERS, defaultSort: "-createdAt" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>(["shippingCountry"])

  const query = useMemo(() => (picked.onlySelected ? { ...list.query, filters: { ...list.query.filters, ids: picked.workflowIds } } : list.query), [list.query, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "orders">("orders", query)
  const counts = useFacetCounts("orders", query, "status", ORDER_STATUSES)

  const columns = useMemo<DataColumn<Order>[]>(
    () => [
      { id: "number", header: "Order", sortId: "number", hideable: false, className: "w-32 ps-4", cell: (row) => <span className="font-mono text-xs font-medium">{row.number}</span> },
      {
        id: "createdAt",
        header: "Placed",
        sortId: "createdAt",
        sortDescFirst: true,
        className: "w-36",
        cell: (row) => (
          <span className="flex flex-col">
            <span>{formatDate(row.createdAt)}</span>
            <span className="text-xs text-muted-foreground">{formatDate(row.createdAt, "time")}</span>
          </span>
        ),
      },
      {
        id: "customer",
        header: "Customer",
        sortId: "customer",
        cell: (row) => (
          <span className="flex min-w-0 flex-col">
            <RowLink href={`/customers?open=${row.customerId}`}>{row.customerName}</RowLink>
            <span className="truncate text-xs text-muted-foreground">{row.customerCompany}</span>
          </span>
        ),
      },
      { id: "channel", header: "Channel", className: "w-28", cell: (row) => metaOf(ORDER_CHANNEL, row.channel).label },
      { id: "items", header: "Items", className: "w-20 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatNumber(row.itemCount)}</span> },
      {
        id: "status",
        header: "Status",
        sortId: "status",
        className: "w-32",
        cell: (row) => <StatusPill map={ORDER_STATUS} value={row.status} />,
      },
      { id: "total", header: "Total", sortId: "totalCents", sortDescFirst: true, className: "w-32 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatMoney(row.totalCents, { currency: row.currency })}</span> },
      { id: "shippingCountry", header: "Ship to", className: "w-32", cell: (row) => <span className="text-muted-foreground">{row.shippingCountry}</span> },
      {
        id: "failureReason",
        header: "Failure reason",
        className: "max-w-64",
        cell: (row) => (row.failureReason ? <span className="block max-w-64 truncate text-xs text-destructive">{row.failureReason}</span> : <span className="text-muted-foreground">—</span>),
      },
    ],
    []
  )

  const filtered = list.activeFilterCount > 0
  const customerId = list.filters.customer[0]
  const customerName = customerId ? rows.data?.rows.find((row) => row.customerId === customerId)?.customerName : undefined

  return (
    <>
      <PageHeader title="Orders" description="Every order with its items, payments and fulfilment status." actions={<ExportButton resource="orders" ids={picked.onlySelected ? picked.workflowIds : undefined} />} />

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
        noun={filtered ? "matching orders" : "orders"}
        loading={rows.isFetching}
        segments={ORDER_STATUSES.map((status) => ({ value: status, label: ORDER_STATUS[status].label, count: counts[status], active: list.filters.status.includes(status), tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search orders" placeholder="Order number, customer or company" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(ORDER_STATUSES, ORDER_STATUS)} />
        <FacetedFilter title="Channel" value={list.filters.channel} onChange={(value) => list.setFilter("channel", value)} options={optionsOf(ORDER_CHANNELS, ORDER_CHANNEL)} />
        <DateRangeFilter idPrefix="orders" from={list.filters.from[0] ?? ""} to={list.filters.to[0] ?? ""} onFromChange={(value) => list.setFilter("from", value ? [value] : [])} onToChange={(value) => list.setFilter("to", value ? [value] : [])} />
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
            label="Orders"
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
            empty={<EmptyState icon={ShoppingCartIcon} className="border bg-card" title={filtered ? "No orders match" : "No orders yet"} description={filtered ? "Change the dates, or clear the search and filters." : "Orders appear here as customers place them."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        <ExportButton resource="orders" ids={picked.selection} size="sm" />
      </BulkActionBar>

      <OrderSheet id={open} onClose={() => setOpen(null)} />
    </>
  )
}
