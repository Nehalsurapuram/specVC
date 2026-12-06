"use client"

import { ListChecksIcon, PackagePlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { formatMoney, formatNumber, formatPercent, formatRelative } from "@/kit/data/format"
import { useRecord } from "@/kit/data/hooks"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, KpiTiles, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { STOCK_STATE } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

export function ProductSheet({ id, onClose, canRestock, onRestock, onShowTasks }: { id: string | null; onClose: () => void; canRestock: boolean; onRestock: (id: string) => void; onShowTasks: () => void }) {
  const record = useRecord<Resources, "inventory">("inventory", id)
  const item = record.data
  const margin = item && item.priceCents > 0 ? (item.priceCents - item.costCents) / item.priceCents : null
  const daysLeft = item && item.unitsSold30d > 0 ? Math.floor(item.available / (item.unitsSold30d / 30)) : null

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={item ? item.name : "Product"}
      meta={item && <StatusPill map={STOCK_STATE} value={item.stockState} />}
      description={item ? `${item.sku} · ${item.category}` : "Stock level, reorder settings and sales."}
      footer={
        item && (
          <>
            {canRestock && (
              <Button onClick={() => onRestock(item.id)}>
                <PackagePlusIcon data-icon="inline-start" />
                Create restock task
              </Button>
            )}
            {item.openRestockTasks > 0 && (
              <Button variant="outline" onClick={onShowTasks}>
                <ListChecksIcon data-icon="inline-start" />
                View restock tasks
              </Button>
            )}
          </>
        )
      }
    >
      {record.isError ? (
        <SheetError error={record.error} onRetry={() => record.refetch()} />
      ) : !item ? (
        <SheetLoading />
      ) : (
        <>
          <KpiTiles
            items={[
              { label: "Available", value: formatNumber(item.available), tone: item.stockState === "out" ? "danger" : item.stockState === "low" ? "warning" : undefined },
              { label: "Sold (30 days)", value: formatNumber(item.unitsSold30d) },
              { label: "Reorder point", value: formatNumber(item.reorderPoint) },
              { label: "Days of cover", value: daysLeft === null ? "—" : formatNumber(daysLeft) },
            ]}
          />
          <DetailSection title="Stock">
            <DetailList
              items={[
                { label: "On hand", value: formatNumber(item.onHand), mono: true },
                { label: "Reserved", value: formatNumber(item.reserved), mono: true },
                { label: "Available", value: formatNumber(item.available), mono: true },
                { label: "Reorder quantity", value: formatNumber(item.reorderQuantity), mono: true },
                { label: "Open restock tasks", value: formatNumber(item.openRestockTasks), mono: true },
                { label: "Warehouse", value: item.warehouse },
                { label: "Last updated", value: formatRelative(item.updatedAt) },
              ]}
            />
          </DetailSection>
          <DetailSection title="Product">
            <DetailList
              items={[
                { label: "SKU", value: item.sku, mono: true },
                { label: "Category", value: item.category },
                { label: "Status", value: item.status === "active" ? "Active" : "Discontinued" },
                { label: "Price", value: formatMoney(item.priceCents), mono: true },
                { label: "Unit cost", value: formatMoney(item.costCents), mono: true },
                { label: "Margin", value: margin === null ? null : formatPercent(margin) },
                { label: "Reorder cost", value: formatMoney(item.reorderQuantity * item.costCents), mono: true },
              ]}
            />
          </DetailSection>
        </>
      )}
    </RecordSheet>
  )
}
