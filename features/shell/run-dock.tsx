"use client"

import { CheckIcon, ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { AppActionBridge } from "@/features/intent/app-action-dispatcher"
import { stepState, useRunStore } from "@/features/intent/run-store"
import { STEP_STATUS, WORKFLOW_STATUS } from "@/features/intent/status"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { cn } from "@/lib/utils"

/**
 * A compact view of the active workflow on every page except the Studio.
 * Workflows navigate the user around the app; the dock keeps the run, its
 * current step and any pending approval in view while that happens.
 */
export function RunDock() {
  const pathname = usePathname()
  const workflow = useRunStore((state) => state.workflow)
  const live = useRunStore((state) => state.live)
  const status = useRunStore((state) => state.status)
  const confirmation = useRunStore((state) => state.confirmation)
  const open = useRunStore((state) => state.dockOpen)
  const setOpen = useRunStore((state) => state.setDockOpen)
  const decide = useRunStore((state) => state.decide)
  const busy = useRunStore((state) => state.busy)
  const reset = useRunStore((state) => state.reset)

  const visible = workflow && status && workflow.plan.steps.length > 0 && pathname !== "/studio"
  const steps = workflow?.plan.steps ?? []
  const states = steps.map((step) => ({ step, state: stepState(workflow, live, step.id) }))
  const done = states.filter(({ state }) => state.status === "completed" || state.status === "skipped").length
  const current = states.find(({ state }) => ["running", "verifying", "retrying", "validating", "awaiting_approval", "failed"].includes(state.status))
  const visual = status ? WORKFLOW_STATUS[status] : null
  const active = status === "running" || status === "verifying" || status === "awaiting_approval" || status === "planned"

  return (
    <>
      <AppActionBridge />
      {visible && visual && (
        <section aria-label="Active workflow" className="fixed end-4 bottom-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center gap-2 p-3">
            <StatusBadge tone={visual.tone}>{visual.label}</StatusBadge>
            <span className="min-w-0 flex-1 truncate text-sm font-medium" title={workflow.command}>
              {workflow.objective}
            </span>
            <Button variant="ghost" size="icon-sm" onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"} aria-expanded={open}>
              {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
            </Button>
            {!active && (
              <Button variant="ghost" size="icon-sm" onClick={reset} aria-label="Dismiss">
                <XIcon />
              </Button>
            )}
          </div>
          {open && (
            <div className="flex flex-col gap-3 border-t p-3">
              <div className="flex items-center gap-2">
                <Progress value={steps.length ? (done / steps.length) * 100 : 0} className="flex-1" aria-label="Workflow progress" />
                <span className="text-xs text-muted-foreground tabular-nums">
                  {done}/{steps.length}
                </span>
              </div>
              <ol className="flex flex-col gap-1 text-xs">
                {states.map(({ step, state }) => {
                  const stepVisual = STEP_STATUS[state.status]
                  const Icon = stepVisual.icon
                  return (
                    <li key={step.id} className={cn("flex items-center gap-2", current?.step.id === step.id && "font-medium")}>
                      <Icon className={cn("size-3.5 shrink-0", stepVisual.spin && "animate-spin", stepVisual.tone === "success" && "text-success", stepVisual.tone === "danger" && "text-destructive", stepVisual.tone === "warning" && "text-warning")} aria-hidden />
                      <span className="truncate">{step.title}</span>
                      <span className="ms-auto shrink-0 text-muted-foreground">{stepVisual.label}{state.attempt > 1 ? ` (${state.attempt})` : ""}</span>
                    </li>
                  )
                })}
              </ol>
              {confirmation && (
                <div className="flex flex-col gap-2 rounded-md border border-warning bg-warning/5 p-2 text-xs">
                  <span>{confirmation.summary}</span>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void decide("approved")} disabled={busy}>
                      <CheckIcon data-icon="inline-start" />
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void decide("rejected")} disabled={busy}>
                      Reject
                    </Button>
                  </div>
                </div>
              )}
              <Button variant="outline" size="sm" render={<Link href={`/studio?run=${workflow.id}`} />} nativeButton={false}>
                Open in Intent Studio
              </Button>
            </div>
          )}
        </section>
      )}
    </>
  )
}
