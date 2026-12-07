"use client"

import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import { useRunStore } from "@/features/intent/run-store"
import { WORKFLOW_STATUS } from "@/features/intent/status"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { PAGES, RESOURCE_PAGE, type AppAction } from "@/lib/app-actions/schema"

/** The path an applied action took the user to, if it navigated. */
function pathOf(action: AppAction): string | null {
  switch (action.type) {
    case "navigate":
      return PAGES[action.page].path
    case "select":
    case "open":
      return PAGES[RESOURCE_PAGE[action.resource]].path
    case "dashboard":
      return PAGES.overview.path
    default:
      return null
  }
}

/**
 * Shown at the top of a page a workflow navigated to: which run opened it,
 * its status, and the way back to the run's plan, steps and checks.
 */
export function BackToRun() {
  const pathname = usePathname()
  const workflow = useRunStore((state) => state.workflow)
  const status = useRunStore((state) => state.status)
  const applied = useRunStore((state) => state.applied)
  if (!workflow || pathname === "/studio" || !applied.some((action) => pathOf(action) === pathname)) return null
  const visual = status ? WORKFLOW_STATUS[status] : null
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm" role="status">
      <Button variant="outline" size="sm" render={<Link href={`/studio?run=${workflow.id}`} />} nativeButton={false}>
        <ArrowLeftIcon data-icon="inline-start" />
        Back to run
      </Button>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        Opened by your run: <span className="text-foreground">{workflow.objective}</span>
      </span>
      {visual && <StatusBadge tone={visual.tone}>{visual.label}</StatusBadge>}
    </div>
  )
}
