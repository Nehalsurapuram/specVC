"use client"

import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatMoney, formatNumber } from "@/kit/data/format"
import { useKitMutation, useList } from "@/kit/data/hooks"
import { ConfirmDialog } from "@/features/modules/confirm-dialog"
import { plural } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import type { ActionResult } from "@/features/modules/types"
import { STOCK_STATE, TASK_PRIORITIES, TASK_PRIORITY } from "@/features/modules/vocab"
import { adapter, type Resources } from "@/lib/data"

/** The server's limit for one restock action. */
const MAX_PRODUCTS = 50
const MAX_QUANTITY = 100_000

interface RestockOutput {
  created: { taskId: string; productId: string; sku: string; name: string; quantity: number }[]
  skipped: { productId: string; reason: string }[]
  taskIds: string[]
}

const PRIORITY_ITEMS = Object.fromEntries(TASK_PRIORITIES.map((priority) => [priority, TASK_PRIORITY[priority].label]))

/**
 * The confirmation for creating restock tasks: lists every product with an
 * editable quantity (its reorder quantity by default) and the estimated
 * purchase cost. Only "Create" sends the action, with `confirmed: true`.
 */
export function RestockDialog({ productIds, onOpenChange, onDone }: { productIds: string[] | null; onOpenChange: (open: boolean) => void; onDone: (output: RestockOutput) => void }) {
  const open = productIds !== null
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [priority, setPriority] = useState<string>("high")

  const restock = useKitMutation(
    (input: { productIds: string[]; quantities: Record<string, number>; priority: string }) => adapter.action<ActionResult<RestockOutput>>("inventory", "restock", { ...input, confirmed: true }).then((result) => result.output),
    {
      success: (output) => ({
        title: output.created.length ? `Created ${plural(output.created.length, "restock task")}` : "No new restock tasks",
        description: output.skipped.length ? `${plural(output.skipped.length, "product")} skipped: already ${output.skipped.length === 1 ? "has" : "have"} an open restock task.` : "They are on the Restock tasks tab.",
      }),
      invalidate: ["inventory", "tasks"],
    }
  )

  const products = useList<Resources, "inventory">("inventory", { page: 1, pageSize: MAX_PRODUCTS, filters: { ids: productIds ?? ["none"] } })
  const rows = open ? (products.data?.rows ?? []) : []
  const quantityOf = (id: string, fallback: number) => quantities[id] ?? String(fallback)
  const invalid = rows.filter((row) => {
    const value = Number(quantityOf(row.id, row.reorderQuantity))
    return !Number.isInteger(value) || value < 1 || value > MAX_QUANTITY
  })
  const tooMany = (productIds?.length ?? 0) > MAX_PRODUCTS
  const cost = rows.reduce((sum, row) => sum + Number(quantityOf(row.id, row.reorderQuantity) || 0) * row.costCents, 0)
  const alreadyOpen = rows.filter((row) => row.openRestockTasks > 0).length

  const close = (next: boolean) => {
    if (!next) {
      setQuantities({})
      setPriority("high")
      restock.reset()
    }
    onOpenChange(next)
  }

  const confirm = () => {
    if (!productIds || tooMany || invalid.length > 0 || rows.length === 0) return
    restock.mutate(
      { productIds: rows.map((row) => row.id), quantities: Object.fromEntries(rows.map((row) => [row.id, Number(quantityOf(row.id, row.reorderQuantity))])), priority },
      {
        onSuccess: (output) => {
          close(false)
          onDone(output)
        },
      }
    )
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      wide
      title={`Create ${plural(productIds?.length ?? 0, "restock task")}?`}
      description={tooMany ? `One request can cover at most ${MAX_PRODUCTS} products. Select fewer products and try again.` : "Each product gets one purchasing task for the quantity below. Products that already have an open restock task are skipped."}
      confirmLabel="Create tasks"
      pending={restock.isPending}
      error={restock.error}
      onConfirm={confirm}
    >
      {!tooMany && (
        <div className="flex flex-col gap-3">
          <div className="max-h-72 overflow-y-auto rounded-lg border">
            {products.isPending && open ? (
              <div className="flex flex-col gap-2 p-3">
                {Array.from({ length: Math.min(productIds?.length ?? 1, 5) }, (_, index) => (
                  <Skeleton key={index} className="h-9" />
                ))}
              </div>
            ) : products.isError ? (
              <p className="p-3 text-sm text-destructive">{products.error.message}</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {rows.map((row) => {
                  const value = quantityOf(row.id, row.reorderQuantity)
                  const bad = invalid.includes(row)
                  return (
                    <li key={row.id} className="flex items-center gap-3 px-3 py-2">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">{row.name}</span>
                        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono">{row.sku}</span>
                          <span>{formatNumber(row.available)} available</span>
                          {row.openRestockTasks > 0 ? <span className="text-warning-foreground dark:text-warning">Open task exists, will be skipped</span> : <StatusPill map={STOCK_STATE} value={row.stockState} className="h-4 text-[0.65rem]" />}
                        </span>
                      </div>
                      <Label htmlFor={`restock-${row.id}`} className="sr-only">
                        Quantity for {row.name}
                      </Label>
                      <Input
                        id={`restock-${row.id}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_QUANTITY}
                        value={value}
                        aria-invalid={bad || undefined}
                        onChange={(event) => setQuantities((current) => ({ ...current, [row.id]: event.target.value }))}
                        className="h-7 w-24 text-end font-mono"
                      />
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2">
              <Label htmlFor="restock-priority">Priority</Label>
              <Select items={PRIORITY_ITEMS} value={priority} onValueChange={(value) => value && setPriority(value)}>
                <SelectTrigger id="restock-priority" size="sm" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    {TASK_PRIORITIES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {TASK_PRIORITY[value].label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <span className="text-muted-foreground">
              Estimated cost <span className="font-mono font-medium text-foreground tabular-nums">{formatMoney(cost)}</span>
            </span>
          </div>
          {invalid.length > 0 && <p className="text-sm text-destructive">Quantities must be whole numbers from 1 to {formatNumber(MAX_QUANTITY)}.</p>}
          {alreadyOpen > 0 && alreadyOpen === rows.length && <p className="text-sm text-muted-foreground">Every selected product already has an open restock task, so nothing new would be created.</p>}
        </div>
      )}
    </ConfirmDialog>
  )
}
