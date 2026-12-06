"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useOptimistic, useTransition } from "react"

import { Spinner } from "@/components/ui/spinner"
import { Segmented } from "@/kit/ui-patterns/segmented"
import type { OverviewRange } from "@/lib/queries/overview"

const OPTIONS: { value: OverviewRange; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "month", label: "This month" },
]

/** Writes `?range=` and lets the server render the new numbers. */
export function RangeControl({ value }: { value: OverviewRange }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pending, startTransition] = useTransition()
  const [shown, setShown] = useOptimistic(value)

  return (
    <div className="flex items-center gap-2">
      {pending && <Spinner className="text-muted-foreground" />}
      <Segmented
        aria-label="Date range"
        className="w-auto"
        value={shown}
        options={OPTIONS}
        onChange={(range) => {
          const params = new URLSearchParams(searchParams.toString())
          params.set("range", range)
          startTransition(() => {
            setShown(range)
            router.replace(`${pathname}?${params.toString()}`, { scroll: false })
          })
        }}
      />
    </div>
  )
}
