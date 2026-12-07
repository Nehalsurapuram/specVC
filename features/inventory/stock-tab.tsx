"use client"

import { PackageIcon, PackagePlusIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatNumber } from "@/kit/data/format"
import { useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { plural } from "@/features/modules/format"
import { CountStrip, ExportButton, ResetButton, SearchBox, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { PRODUCT_CATEGORIES, STOCK_STATE } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { ProductSheet } from "./product-sheet"
import { RestockDialog } from "./restock-dialog"

const FILTERS = ["category", "stock"] as const
const STOCK_VALUES = ["out", "low", "ok"] as const
const STRIP_TONES = { out: "danger", low: "warning", ok: "success" } as const

type Item = Resources["inventory"]

export function StockTab({ onShowTasks }: { onShowTasks: () => void }) {
  // An empty default sort lets the server put the items closest to running out first.
  const list = useListState({ filters: FILTERS, defaultSort: "" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>(["warehouse"])
  const [restocking, setRestocking] = useState<string[] | null>(null)
  const can = useCan()
  const canRestock = can("tasks:create") && can("inventory:write")

  const query = useMemo(() => (picked.onlySelected ? { ...list.query, filters: { ...list.query.filters, ids: picked.workflowIds } } : list.query), [list.query, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "inventory">("inventory", query)
  const counts = useFacetCounts("inventory", query, "stock", STOCK_VALUES)

  const columns = useMemo<DataColumn<Item>[]>(
    () => [
      { id: "sku", header: "SKU", sortId: "sku", className: "w-36 ps-4", cell: (row) => <span className="font-mono text-xs">{row.sku}</span> },
      {
        id: "name",
        header: "Product",
        sortId: "name",
        hideable: false,
        cell: (row) => (
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{row.name}</span>
            {row.status !== "active" && <span className="text-xs text-muted-foreground">Discontinued</span>}
          </span>
        ),
      },
      { id: "category", header: "Category", sortId: "category", className: "w-36", cell: (row) => <span className="text-muted-foreground">{row.category}</span> },
      {
        id: "available",
        header: "Available / on hand",
        sortId: "available",
        className: "w-40 text-end",
        cell: (row) => (
          <span className="font-mono tabular-nums">
            <span className={cn("font-medium", row.stockState === "out" && "text-destructive")}>{formatNumber(row.available)}</span>
            <span className="text-muted-foreground"> / {formatNumber(row.onHand)}</span>
          </span>
        ),
      },
      { id: "reorderPoint", header: "Reorder point", className: "w-32 text-end", cell: (row) => <span className="font-mono text-muted-foreground tabular-nums">{formatNumber(row.reorderPoint)}</span> },
      { id: "stockState", header: "Stock", className: "w-32", cell: (row) => <StatusPill map={STOCK_STATE} value={row.stockState} /> },
      { id: "sold", header: "Sold (30 days)", sortId: "sold", sortDescFirst: true, className: "w-32 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatNumber(row.unitsSold30d)}</span> },
      {
        id: "openRestockTasks",
        header: "Open restock tasks",
        className: "w-40 text-end",
        cell: (row) => (row.openRestockTasks > 0 ? <span className="font-mono font-medium text-info tabular-nums">{formatNumber(row.openRestockTasks)}</span> : <span className="font-mono text-muted-foreground tabular-nums">0</span>),
      },
      { id: "warehouse", header: "Warehouse", className: "w-32", cell: (row) => <span className="text-muted-foreground">{row.warehouse}</span> },
    ],
    []
  )

  const filtered = list.activeFilterCount > 0

  return (
    <>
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
        noun={filtered ? "matching products" : "products"}
        loading={rows.isFetching}
        segments={STOCK_VALUES.map((state) => ({ value: state, label: STOCK_STATE[state].label, count: counts[state], active: list.filters.stock.includes(state), tone: STRIP_TONES[state] }))}
        onSegment={(state) => list.setFilter("stock", list.filters.stock.length === 1 && list.filters.stock[0] === state ? [] : [state])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search products" placeholder="Product, SKU or category" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Category" value={list.filters.category} onChange={(value) => list.setFilter("category", value)} options={PRODUCT_CATEGORIES.map((category) => ({ value: category, label: category }))} />
        <FacetedFilter title="Stock" value={list.filters.stock} onChange={(value) => list.setFilter("stock", value)} options={STOCK_VALUES.map((state) => ({ value: state, label: STOCK_STATE[state].label }))} />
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
            label="Inventory"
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
            empty={<EmptyState icon={PackageIcon} className="border bg-card" title={filtered ? "No products match" : "No products"} description={filtered ? "Clear the search and filters to see the whole catalog." : "Products appear here once the catalog is loaded."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        {canRestock && (
          <Button size="sm" onClick={() => setRestocking(picked.selection)}>
            <PackagePlusIcon data-icon="inline-start" />
            Create restock tasks
          </Button>
        )}
        <ExportButton resource="inventory" ids={picked.selection} size="sm" />
      </BulkActionBar>

      <ProductSheet id={open && !open.startsWith("tsk_") ? open : null} onClose={() => setOpen(null)} canRestock={canRestock} onRestock={(id) => setRestocking([id])} onShowTasks={onShowTasks} />

      <RestockDialog
        productIds={restocking}
        onOpenChange={(next) => !next && setRestocking(null)}
        onDone={(output) => {
          picked.setSelection([])
          const skipped = output.skipped.length ? ` ${plural(output.skipped.length, "product")} skipped: already ${output.skipped.length === 1 ? "has" : "have"} an open restock task.` : ""
          toast.add({
            type: output.created.length ? "success" : "info",
            title: output.created.length ? `Created ${plural(output.created.length, "restock task")}` : "No new restock tasks",
            description: `${output.created.length ? "Track them on the Restock tasks tab." : ""}${skipped}`.trim(),
            actionProps: { children: "View tasks", onClick: onShowTasks },
          })
        }}
      />
    </>
  )
}
