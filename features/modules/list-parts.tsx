"use client"

import { DownloadIcon, SearchIcon, SparklesIcon, XIcon } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { Fragment } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { formatNumber } from "@/kit/data/format"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { useNavVersion } from "@/features/intent/nav-version"
import { useCan } from "@/features/session/session-context"
import { cn } from "@/lib/utils"

import { metaOf, type MetaMap } from "./vocab"

/**
 * Remounts its children whenever a workflow navigates, so list state that the
 * kit mirrors locally (the search box) is read again from the new address.
 */
export function NavRemount({ children }: { children: React.ReactNode }) {
  const version = useNavVersion((state) => state.version)
  return <Fragment key={version}>{children}</Fragment>
}

export function StatusPill({ map, value, className }: { map: MetaMap; value: string; className?: string }) {
  const meta = metaOf(map, value)
  return (
    <StatusBadge tone={meta.tone} className={className}>
      {meta.label}
    </StatusBadge>
  )
}

export function SearchBox({ value, onChange, label, placeholder, className }: { value: string; onChange: (value: string) => void; label: string; placeholder: string; className?: string }) {
  return (
    <InputGroup className={cn("w-full sm:w-64", className)}>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
    </InputGroup>
  )
}

/** Two date inputs bound to the `from` and `to` filters (YYYY-MM-DD; `to` covers the whole day on the server). */
export function DateRangeFilter({ from, to, onFromChange, onToChange, idPrefix }: { from: string; to: string; onFromChange: (value: string) => void; onToChange: (value: string) => void; idPrefix: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <Label htmlFor={`${idPrefix}-from`} className="sr-only">
        From date
      </Label>
      <Input id={`${idPrefix}-from`} type="date" value={from} max={to || undefined} onChange={(event) => onFromChange(event.target.value)} className="h-7 w-36 text-xs" />
      <span className="text-xs text-muted-foreground" aria-hidden>
        to
      </span>
      <Label htmlFor={`${idPrefix}-to`} className="sr-only">
        To date
      </Label>
      <Input id={`${idPrefix}-to`} type="date" value={to} min={from || undefined} onChange={(event) => onToChange(event.target.value)} className="h-7 w-36 text-xs" />
    </div>
  )
}

/** A removable chip for a filter that has no control of its own (a customer id set by a link or workflow). */
export function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Button variant="secondary" size="sm" onClick={onRemove} aria-label={`Remove filter: ${label}`}>
      {label}
      <XIcon data-icon="inline-end" />
    </Button>
  )
}

export function ResetButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      Reset
    </Button>
  )
}

/** Shown while `?selected=` holds rows a workflow picked. */
export function SelectionBanner({ count, onlySelected, onToggleOnly, onDismiss }: { count: number; onlySelected: boolean; onToggleOnly: () => void; onDismiss: () => void }) {
  if (count === 0) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 py-1.5 ps-3 pe-1.5 text-sm">
      <SparklesIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <span className="me-auto">
        <span className="font-mono font-medium tabular-nums">{formatNumber(count)}</span> {count === 1 ? "record" : "records"} selected by a workflow
      </span>
      <Button variant="ghost" size="sm" onClick={onToggleOnly}>
        {onlySelected ? "Show all rows" : "Show only these"}
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss workflow selection" onClick={onDismiss}>
        <XIcon />
      </Button>
    </div>
  )
}

const NOT_EXPORTED = ["open", "selected", "page", "size", "tab"]

/**
 * A plain link to the CSV export with the page's own filters. Hidden for roles
 * without data:export; the server checks the permission again.
 */
export function ExportButton({ resource, ids, size = "default" }: { resource: "transactions" | "orders" | "customers" | "inventory" | "tickets"; ids?: string[]; size?: "default" | "sm" }) {
  const can = useCan()
  const params = useSearchParams()
  if (!can("data:export")) return null
  const search = new URLSearchParams(params.toString())
  NOT_EXPORTED.forEach((key) => search.delete(key))
  if (ids?.length) search.set("selected", ids.join(","))
  const query = search.toString()
  return (
    <Button variant="outline" size={size} render={<a href={`/api/export/${resource}${query ? `?${query}` : ""}`} download />} nativeButton={false}>
      <DownloadIcon data-icon="inline-start" />
      Export CSV
    </Button>
  )
}

export interface CountSegment {
  value: string
  label: string
  count: number | undefined
  active: boolean
  tone?: "success" | "warning" | "danger" | "info" | "muted"
}

const TONE_DOT: Record<NonNullable<CountSegment["tone"]>, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-info",
  muted: "bg-muted-foreground/50",
}

/**
 * A compact strip above a table: the total from the list result, then one
 * count per status (each a real count from the server) that toggles the filter.
 */
export function CountStrip({ total, noun, segments, onSegment, loading }: { total: number | undefined; noun: string; segments?: CountSegment[]; onSegment?: (value: string) => void; loading?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 rounded-xl bg-card px-3 py-2 text-sm shadow-(--surface-shadow)">
      <span className="me-3 flex items-baseline gap-1.5">
        <span className={cn("font-mono text-base font-semibold tabular-nums", loading && "text-muted-foreground")}>{total === undefined ? "–" : formatNumber(total)}</span>
        <span className="text-muted-foreground">{noun}</span>
      </span>
      {segments?.map((segment) => (
        <button
          key={segment.value}
          type="button"
          aria-pressed={segment.active}
          onClick={() => onSegment?.(segment.value)}
          className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", segment.active && "bg-muted text-foreground")}
        >
          {segment.tone && <span className={cn("size-1.5 rounded-full", TONE_DOT[segment.tone])} aria-hidden />}
          {segment.label}
          <span className="font-mono text-foreground tabular-nums">{segment.count === undefined ? "–" : formatNumber(segment.count)}</span>
        </button>
      ))}
    </div>
  )
}
