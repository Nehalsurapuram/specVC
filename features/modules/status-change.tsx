"use client"

import Link from "next/link"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

import { metaOf, type MetaMap } from "./vocab"

/** A link inside a clickable table row: following it does not also open the row. */
export function RowLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} onClick={(event) => event.stopPropagation()} className={cn("truncate underline-offset-4 hover:underline", className)}>
      {children}
    </Link>
  )
}

/**
 * Picks the next status from the transitions the server allows. Nothing is
 * sent from here: `onApply` hands the choice to the page, which confirms it.
 */
export function StatusChange({ current, next, map, onApply, disabled, label }: { current: string; next: readonly string[]; map: MetaMap; onApply: (status: string) => void; disabled?: boolean; label: string }) {
  const [choice, setChoice] = useState<string | null>(null)
  const items = Object.fromEntries(next.map((status) => [status, metaOf(map, status).label]))
  if (next.length === 0) {
    return <p className="text-sm text-muted-foreground">{metaOf(map, current).label} is a final status; it cannot be changed.</p>
  }
  const value = choice && next.includes(choice) ? choice : null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select items={items} value={value} onValueChange={(status) => setChoice(status)}>
        <SelectTrigger aria-label={label} className="w-48">
          <SelectValue placeholder="Choose a status" />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {next.map((status) => (
              <SelectItem key={status} value={status}>
                {metaOf(map, status).label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Button
        disabled={!value || disabled}
        onClick={() => {
          if (value) onApply(value)
        }}
      >
        Update status
      </Button>
    </div>
  )
}
