"use client"

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { NotFoundError } from "@/kit/data/adapter"
import { ErrorState } from "@/kit/ui-patterns/query-state"
import { cn } from "@/lib/utils"

/**
 * The record panel beside every module table. It is open while `id` is set
 * (from `?open=`), so the table keeps its place behind it.
 */
export function RecordSheet({
  open,
  onClose,
  title,
  description,
  meta,
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  description?: React.ReactNode
  /** Badges beside the title. */
  meta?: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-lg">
        <SheetHeader className="border-b pe-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-heading text-lg">{title}</SheetTitle>
            {meta}
          </div>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">
          <div className="flex flex-col gap-6">{children}</div>
        </div>
        {footer && <SheetFooter className="flex-row flex-wrap border-t">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  )
}

export function DetailSection({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export interface DetailItem {
  label: string
  value: React.ReactNode
  /** Monospace, for ids, amounts and codes. */
  mono?: boolean
}

export function DetailList({ items }: { items: DetailItem[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
      {items.map((item) => (
        <div key={item.label} className="contents">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className={cn("min-w-0 break-words", item.mono && "font-mono tabular-nums")}>{item.value ?? <span className="text-muted-foreground">—</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Small figure tiles at the top of a record. */
export function KpiTiles({ items }: { items: { label: string; value: React.ReactNode; tone?: "danger" | "warning" }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 px-3 py-2">
          <span className="text-xs text-muted-foreground">{item.label}</span>
          <span className={cn("font-mono text-lg font-semibold tabular-nums", item.tone === "danger" && "text-destructive", item.tone === "warning" && "text-warning-foreground dark:text-warning")}>{item.value}</span>
        </div>
      ))}
    </div>
  )
}

export function SheetLoading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-16" />
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-5" />
      ))}
      <Skeleton className="h-32" />
    </div>
  )
}

export function SheetError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (error instanceof NotFoundError) {
    return <ErrorState error={new Error("This record does not exist or was removed.")} />
  }
  return <ErrorState error={error} onRetry={onRetry} />
}
