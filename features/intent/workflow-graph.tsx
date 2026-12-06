"use client"

import "@xyflow/react/dist/style.css"

import { Background, Controls, Handle, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react"
import { LockIcon, ShieldAlertIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useMemo } from "react"

import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { cn } from "@/lib/utils"
import type { PlanStep } from "@/lib/workflow/types"

import { stepState, type LiveStep } from "./run-store"
import { RISK_TONE, STEP_STATUS } from "./status"
import type { WorkflowView } from "./types"

type StepNodeData = {
  step: PlanStep
  state: ReturnType<typeof stepState>
  denied: boolean
}

type StepNode = Node<StepNodeData, "step">

const NODE_WIDTH = 248
const NODE_HEIGHT = 112
const GAP_X = 64
const GAP_Y = 24

function StepNodeView({ data }: NodeProps<StepNode>) {
  const { step, state, denied } = data
  const visual = STEP_STATUS[state.status]
  const Icon = visual.icon
  return (
    <div
      className={cn(
        "flex w-[248px] flex-col gap-1.5 rounded-lg border bg-card p-3 text-card-foreground shadow-xs transition-colors",
        state.status === "running" && "border-info ring-2 ring-info/20",
        state.status === "retrying" && "border-warning ring-2 ring-warning/20",
        state.status === "awaiting_approval" && "border-warning",
        state.status === "failed" && "border-destructive",
        state.status === "completed" && "border-success/60"
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-2 !border-0 !bg-border" isConnectable={false} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground tabular-nums">{step.id.toUpperCase()}</span>
        <StatusBadge tone={visual.tone} dot={false} className="h-5 px-1.5 text-[11px]">
          <Icon className={cn("size-3", visual.spin && "animate-spin")} aria-hidden />
          {visual.label}
        </StatusBadge>
      </div>
      <div className="truncate text-sm font-medium" title={step.title}>
        {step.title}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <code className="truncate font-mono">{step.tool}</code>
        {step.requiresConfirmation && <LockIcon className="size-3 shrink-0" aria-label="Requires confirmation" />}
        {denied && <ShieldAlertIcon className="size-3 shrink-0 text-destructive" aria-label="Permission denied" />}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">{state.error ? state.error.message : (state.summary ?? step.expectedResult)}</span>
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          {state.attempt > 1 && <span>try {state.attempt}/{state.maxAttempts}</span>}
          <StatusBadge tone={RISK_TONE[step.risk] ?? "muted"} dot={false} className="h-4 px-1 text-[10px] capitalize">
            {step.risk}
          </StatusBadge>
        </span>
      </div>
      <Handle type="source" position={Position.Right} className="!size-2 !border-0 !bg-border" isConnectable={false} />
    </div>
  )
}

const NODE_TYPES = { step: StepNodeView }

/** Columns by dependency depth: steps in the same column can run in parallel. */
function layout(steps: PlanStep[]): Map<string, { x: number; y: number }> {
  const byId = new Map(steps.map((step) => [step.id, step]))
  const depth = new Map<string, number>()
  const depthOf = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const value = Math.max(-1, ...(byId.get(id)?.dependsOn ?? []).map((dependency) => depthOf(dependency, seen))) + 1
    depth.set(id, value)
    return value
  }
  const columns = new Map<number, string[]>()
  for (const step of steps) {
    const column = depthOf(step.id)
    columns.set(column, [...(columns.get(column) ?? []), step.id])
  }
  const tallest = Math.max(1, ...[...columns.values()].map((ids) => ids.length))
  const positions = new Map<string, { x: number; y: number }>()
  for (const [column, ids] of columns) {
    const offset = ((tallest - ids.length) * (NODE_HEIGHT + GAP_Y)) / 2
    ids.forEach((id, row) => positions.set(id, { x: column * (NODE_WIDTH + GAP_X), y: offset + row * (NODE_HEIGHT + GAP_Y) }))
  }
  return positions
}

export function WorkflowGraph({ workflow, live, className }: { workflow: WorkflowView; live: Record<string, LiveStep>; className?: string }) {
  const { resolvedTheme } = useTheme()
  const steps = workflow.plan.steps

  const { nodes, edges } = useMemo(() => {
    const positions = layout(steps)
    const nodes: StepNode[] = steps.map((step) => ({
      id: step.id,
      type: "step",
      position: positions.get(step.id) ?? { x: 0, y: 0 },
      draggable: false,
      selectable: false,
      data: { step, state: stepState(workflow, live, step.id), denied: workflow.steps.find((stored) => stored.stepKey === step.id)?.permissionDecision === "denied" },
    }))
    const edges: Edge[] = steps.flatMap((step) =>
      step.dependsOn.map((dependency) => {
        const target = stepState(workflow, live, step.id).status
        return {
          id: `${dependency}-${step.id}`,
          source: dependency,
          target: step.id,
          animated: target === "running" || target === "validating" || target === "retrying",
          style: { stroke: "var(--muted-foreground)", strokeWidth: 1.5, opacity: target === "skipped" || target === "cancelled" ? 0.35 : 0.8 },
        }
      })
    )
    return { nodes, edges }
  }, [live, steps, workflow])

  const columns = new Set(nodes.map((node) => node.position.x)).size
  const rows = Math.max(1, ...[...new Set(nodes.map((node) => node.position.x))].map((x) => nodes.filter((node) => node.position.x === x).length))
  const height = Math.min(420, Math.max(180, rows * (NODE_HEIGHT + GAP_Y) + 48))

  return (
    <div className={cn("w-full overflow-hidden rounded-lg border bg-muted/30", className)} style={{ height }} aria-label={`Workflow graph with ${steps.length} steps in ${columns} stages`} role="img">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        colorMode={resolvedTheme === "dark" ? "dark" : "light"}
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.4}
        maxZoom={1.25}
        nodesConnectable={false}
        nodesDraggable={false}
        elementsSelectable={false}
        panOnScroll={false}
        zoomOnScroll={false}
        preventScrolling={false}
        style={{ background: "transparent" }}
      >
        <Background gap={20} size={1} />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  )
}
