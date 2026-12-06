import {
  ClipboardCheckIcon,
  CompassIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  GitForkIcon,
  HistoryIcon,
  type LucideIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  XIcon,
} from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { cn } from "@/lib/utils"

import { Section, SectionHeading } from "./section-heading"

/** Small static mock-ups built from the same primitives as the app. Decorative: the card text carries the meaning. */

function NavigationVisual() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 font-mono text-xs text-muted-foreground">
        <CompassIcon className="size-3.5 shrink-0" />
        <span className="truncate">
          /transactions?<span className="text-foreground">status=failed</span>&amp;<span className="text-foreground">range=7d</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {["Status: failed", "Last 7 days"].map((chip) => (
          <span key={chip} className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            {chip}
            <XIcon className="size-3" />
          </span>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {[0, 1, 2].map((row) => (
          <div key={row} className={cn("flex items-center gap-2 rounded-md px-2 py-1", row === 0 && "bg-primary/5")}>
            <span className={cn("size-3 rounded-sm border", row === 0 && "border-primary bg-primary")} />
            <span className="h-1.5 w-16 rounded-full bg-muted-foreground/20" />
            <span className="ms-auto h-1.5 w-8 rounded-full bg-destructive/40" />
          </div>
        ))}
      </div>
    </div>
  )
}

function ParallelVisual() {
  return (
    <div className="flex items-center gap-2 text-xs">
      <div className="flex flex-col gap-2">
        {["searchTransactions", "searchOrders"].map((tool) => (
          <span key={tool} className="rounded-md border bg-background px-2 py-1 font-mono shadow-(--surface-shadow)">
            {tool}
          </span>
        ))}
      </div>
      <div className="flex h-14 w-5 flex-col justify-between">
        <span className="h-1/2 rounded-se-md border-e border-t border-primary/40" />
        <span className="h-1/2 rounded-ee-md border-e border-b border-primary/40" />
      </div>
      <span className="h-px w-3 bg-primary/40" />
      <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 font-mono text-primary">generateReport</span>
    </div>
  )
}

function ApprovalVisual() {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-background p-3">
      <div className="flex items-center gap-2">
        <ShieldAlertIcon className="size-4 text-warning-foreground dark:text-warning" />
        <span className="font-mono text-xs font-medium">createRestockTask</span>
        <StatusBadge tone="warning" className="ms-auto">
          Awaiting approval
        </StatusBadge>
      </div>
      <p className="text-xs text-muted-foreground">Creates restock tasks for low-stock products.</p>
      <div className="flex gap-2">
        <span className={cn(buttonVariants({ size: "xs" }), "pointer-events-none")}>Approve</span>
        <span className={cn(buttonVariants({ size: "xs", variant: "outline" }), "pointer-events-none")}>Reject</span>
      </div>
    </div>
  )
}

function RecoveryVisual() {
  return (
    <ol className="flex flex-col gap-2 text-xs">
      <li className="flex items-center gap-2">
        <span className="font-mono">searchOrders</span>
        <span className="text-muted-foreground">attempt 1</span>
        <StatusBadge tone="danger" className="ms-auto">
          Timed out
        </StatusBadge>
      </li>
      <li className="flex items-center gap-2">
        <span className="font-mono">searchOrders</span>
        <span className="text-muted-foreground">attempt 2</span>
        <StatusBadge tone="success" className="ms-auto">
          Completed
        </StatusBadge>
      </li>
      <li className="flex items-center gap-2 border-t pt-2">
        <RotateCcwIcon className="size-3.5 text-muted-foreground" />
        <span className="font-mono">updateOrderStatus</span>
        <StatusBadge tone="muted" className="ms-auto">
          Compensated
        </StatusBadge>
      </li>
    </ol>
  )
}

function AuditVisual() {
  const rows = [
    ["intent.interpreted", "info"],
    ["permission.granted", "success"],
    ["approval.requested", "warning"],
    ["step.verified", "success"],
  ] as const
  return (
    <ul className="flex flex-col divide-y rounded-lg border bg-background font-mono text-xs">
      {rows.map(([event, tone], index) => (
        <li key={event} className="flex items-center gap-2 px-3 py-1.5">
          <span className="num text-muted-foreground">10:42:0{index + 1}</span>
          <span className="truncate">{event}</span>
          <span
            className={cn(
              "ms-auto size-1.5 shrink-0 rounded-full",
              tone === "info" && "bg-info",
              tone === "success" && "bg-success",
              tone === "warning" && "bg-warning"
            )}
          />
        </li>
      ))}
    </ul>
  )
}

function ExportVisual() {
  const bars = [40, 65, 50, 80, 60, 95]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-1.5 rounded-lg border bg-background px-3 pt-3 pb-2">
        {bars.map((height, index) => (
          <span key={index} className="flex-1 rounded-t-sm bg-primary/70 even:bg-chart-2" style={{ height: `${height * 0.5}px` }} />
        ))}
      </div>
      <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
        <FileSpreadsheetIcon className="size-4 text-success" />
        <span className="font-mono">pending-orders.csv</span>
        <DownloadIcon className="ms-auto size-3.5 text-muted-foreground" />
      </div>
    </div>
  )
}

const CAPABILITIES: { icon: LucideIcon; title: string; description: string; visual: React.ComponentType }[] = [
  {
    icon: CompassIcon,
    title: "Navigation and filters on real pages",
    description: "Results land in the actual screens: the page opens, filters are applied and the matching records are selected.",
    visual: NavigationVisual,
  },
  {
    icon: GitForkIcon,
    title: "Multi-step workflows",
    description: "Objectives that need several tools become one plan. Independent steps run in parallel; dependent ones wait for their inputs.",
    visual: ParallelVisual,
  },
  {
    icon: ClipboardCheckIcon,
    title: "Approvals for risky actions",
    description: "Writes that change orders, stock or tasks show a summary and wait for an explicit yes before anything is committed.",
    visual: ApprovalVisual,
  },
  {
    icon: RotateCcwIcon,
    title: "Failure recovery",
    description: "Transient errors are retried with bounded exponential backoff. If a later step fails, completed writes are compensated.",
    visual: RecoveryVisual,
  },
  {
    icon: HistoryIcon,
    title: "Audit trail",
    description: "Every interpretation, permission decision, approval and step result is written to an append-only log you can review.",
    visual: AuditVisual,
  },
  {
    icon: DownloadIcon,
    title: "CSV export and reports",
    description: "Turn any result into a CSV download or a stored report, with the same permission checks as everything else.",
    visual: ExportVisual,
  },
]

export function Capabilities() {
  return (
    <Section id="capabilities" labelledBy="capabilities-title">
      <SectionHeading
        id="capabilities-title"
        eyebrow="Capabilities"
        title="Built to finish the work, not describe it"
        lede="Each capability is a registered, typed tool or a guarantee of the execution engine. Nothing runs that is not in the registry."
      />
      <ul className="mt-16 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {CAPABILITIES.map((capability) => (
          <li key={capability.title} className="group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-(--surface-shadow)">
            <div aria-hidden className="flex min-h-44 flex-col justify-center border-b bg-muted/40 p-5 transition-colors duration-300 ease-smooth-out group-hover:bg-muted/60">
              <capability.visual />
            </div>
            <div className="flex flex-col gap-2 p-6">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <capability.icon className="size-4" aria-hidden />
                </span>
                <h3 className="font-semibold tracking-tight">{capability.title}</h3>
              </div>
              <p className="text-sm text-pretty text-muted-foreground">{capability.description}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}
