"use client"

import { ReceiptIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatDate, formatMoney } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { CountStrip, DateRangeFilter, ExportButton, FilterChip, NavRemount, ResetButton, SearchBox, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { RowLink } from "@/features/modules/status-change"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { optionsOf, PAYMENT_METHOD, PAYMENT_METHODS, TRANSACTION_STATUS, TRANSACTION_STATUSES, TRANSACTION_TYPE, TRANSACTION_TYPES, metaOf } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { TransactionSheet } from "./transaction-sheet"

const FILTERS = ["status", "method", "type", "from", "to", "customer"] as const

type Transaction = Resources["transactions"]

const STRIP_TONES = { succeeded: "success", failed: "danger", pending: "warning", refunded: "info" } as const

export function TransactionsPage() {
  return (
    <NavRemount>
      <TransactionsList />
    </NavRemount>
  )
}

function TransactionsList() {
  const list = useListState({ filters: FILTERS, defaultSort: "-createdAt" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>(["type"])

  const query = useMemo(() => (picked.onlySelected ? { ...list.query, filters: { ...list.query.filters, ids: picked.workflowIds } } : list.query), [list.query, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "transactions">("transactions", query)
  const counts = useFacetCounts("transactions", query, "status", TRANSACTION_STATUSES)

  const columns = useMemo<DataColumn<Transaction>[]>(
    () => [
      { id: "reference", header: "Reference", hideable: false, className: "w-36", cell: (row) => <span className="font-mono text-xs">{row.reference}</span> },
      {
        id: "createdAt",
        header: "Date",
        sortId: "createdAt",
        sortDescFirst: true,
        className: "w-40",
        cell: (row) => (
          <span className="flex flex-col">
            <span>{formatDate(row.createdAt)}</span>
            <span className="text-xs text-muted-foreground">{formatDate(row.createdAt, "time")}</span>
          </span>
        ),
      },
      { id: "customer", header: "Customer", sortId: "customer", cell: (row) => <RowLink href={`/customers?open=${row.customerId}`}>{row.customerName}</RowLink> },
      {
        id: "order",
        header: "Order",
        className: "w-32",
        cell: (row) => (row.orderId ? <RowLink href={`/orders?open=${row.orderId}`} className="font-mono text-xs">{row.orderNumber ?? row.orderId}</RowLink> : <span className="text-muted-foreground">—</span>),
      },
      { id: "method", header: "Method", className: "w-32", cell: (row) => metaOf(PAYMENT_METHOD, row.method).label },
      { id: "type", header: "Type", className: "w-24", cell: (row) => metaOf(TRANSACTION_TYPE, row.type).label },
      { id: "status", header: "Status", sortId: "status", className: "w-28", cell: (row) => <StatusPill map={TRANSACTION_STATUS} value={row.status} /> },
      {
        id: "amount",
        header: "Amount",
        sortId: "amountCents",
        sortDescFirst: true,
        className: "w-32 text-end",
        cell: (row) => <span className={cn("font-mono tabular-nums", row.type === "refund" && "text-muted-foreground")}>{row.type === "refund" ? `−${formatMoney(row.amountCents)}` : formatMoney(row.amountCents)}</span>,
      },
      { id: "failureCode", header: "Failure code", className: "w-40", cell: (row) => (row.failureCode ? <span className="font-mono text-xs text-destructive">{row.failureCode}</span> : <span className="text-muted-foreground">—</span>) },
    ],
    []
  )

  const filtered = list.activeFilterCount > 0
  const customerId = list.filters.customer[0]
  const customerName = customerId ? rows.data?.rows.find((row) => row.customerId === customerId)?.customerName : undefined
  const reset = () => {
    picked.setSelection([])
    list.clearFilters()
  }

  return (
    <>
      <PageHeader title="Transactions" description="Payments and refunds from every channel, with processor failure details." actions={<ExportButton resource="transactions" ids={picked.onlySelected ? picked.workflowIds : undefined} />} />

      <SelectionBanner count={picked.workflowIds.length} onlySelected={picked.onlySelected} onToggleOnly={() => {
          list.setPage(1)
          picked.setOnlySelected(!picked.onlySelected)
        }} onDismiss={picked.dismiss} />

      <CountStrip
        total={rows.data?.total}
        noun={filtered ? "matching transactions" : "transactions"}
        loading={rows.isFetching}
        segments={TRANSACTION_STATUSES.map((status) => ({ value: status, label: TRANSACTION_STATUS[status].label, count: counts[status], active: list.filters.status.includes(status), tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search transactions" placeholder="Reference, customer, order, code" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(TRANSACTION_STATUSES, TRANSACTION_STATUS)} />
        <FacetedFilter title="Method" value={list.filters.method} onChange={(value) => list.setFilter("method", value)} options={optionsOf(PAYMENT_METHODS, PAYMENT_METHOD)} />
        <FacetedFilter title="Type" value={list.filters.type} onChange={(value) => list.setFilter("type", value)} options={optionsOf(TRANSACTION_TYPES, TRANSACTION_TYPE)} />
        <DateRangeFilter idPrefix="transactions" from={list.filters.from[0] ?? ""} to={list.filters.to[0] ?? ""} onFromChange={(value) => list.setFilter("from", value ? [value] : [])} onToChange={(value) => list.setFilter("to", value ? [value] : [])} />
        {customerId && <FilterChip label={`Customer: ${customerName ?? customerId}`} onRemove={() => list.setFilter("customer", [])} />}
        {filtered && <ResetButton onClick={reset} />}
        <div className="ms-auto hidden md:block">
          <ColumnMenu columns={columns} hidden={hidden} onHiddenChange={setHidden} />
        </div>
      </div>

      {rows.isError ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            label="Transactions"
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
            empty={<EmptyState icon={ReceiptIcon} className="border bg-card" title={filtered ? "No transactions match" : "No transactions yet"} description={filtered ? "Change the dates, or clear the search and filters." : "Payments appear here as orders are paid."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        <ExportButton resource="transactions" ids={picked.selection} size="sm" />
      </BulkActionBar>

      <TransactionSheet id={open} onClose={() => setOpen(null)} />
    </>
  )
}
