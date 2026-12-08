"use client"

import { PresentationIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { Button } from "@/components/ui/button"
import { formatRelative } from "@/kit/data/format"

import { PRESENTATION_COOKIE } from "./presentation"

/** Starts or ends presentation mode (see ./presentation.ts). Only the Overview reads the cookie. */
export function PresentationToggle({ since }: { since: string | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const set = (value: string | null) => {
    document.cookie = value ? `${PRESENTATION_COOKIE}=${value}; path=/; max-age=${60 * 60 * 24 * 7}; samesite=lax` : `${PRESENTATION_COOKIE}=; path=/; max-age=0; samesite=lax`
    start(() => router.refresh())
  }
  return since ? (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => set(null)} title="Count every run on the Overview again">
      <PresentationIcon data-icon="inline-start" />
      Show all runs
    </Button>
  ) : (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => set(new Date().toISOString())} title="Hide earlier test runs from the Overview. History and the audit log keep every run.">
      <PresentationIcon data-icon="inline-start" />
      Presentation mode
    </Button>
  )
}

/** The line shown while presentation mode is on. */
export function PresentationNote({ since }: { since: string }) {
  return (
    <p className="px-(--card-spacing) pt-2 text-xs text-muted-foreground">
      Presentation mode: showing runs started {formatRelative(since)}. Earlier runs are hidden here only; Execution History and the audit log keep every run.
    </p>
  )
}
