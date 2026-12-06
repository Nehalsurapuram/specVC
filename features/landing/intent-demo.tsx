"use client"

import {
  ArrowUpIcon,
  BarChart3Icon,
  BoxesIcon,
  CircleCheckIcon,
  ClipboardListIcon,
  CompassIcon,
  CreditCardIcon,
  FileDownIcon,
  type LucideIcon,
  PackageSearchIcon,
  RotateCcwIcon,
  SearchIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  SparklesIcon,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { IconTile } from "@/kit/ui-patterns/icon-tile"
import { StatusBadge, type Tone } from "@/kit/ui-patterns/status-badge"
import { cn } from "@/lib/utils"

/**
 * A scripted simulation of the intent pipeline for the landing hero. Nothing is
 * sent anywhere: each example plays a fixed list of frames on timers. The real
 * pipeline lives behind /overview.
 */

type Risk = "low" | "medium" | "high"
type StepStatus = "pending" | "validating" | "running" | "awaiting" | "retrying" | "completed"
type Stage = "interpreting" | "planned" | "executing" | "done"

type Step = {
  tool: string
  icon: LucideIcon
  /** What the step does, shown while it waits. */
  detail: string
  /** What the step reports when it finishes. */
  done: string
  /** Steps that share a group run in parallel. */
  group: number
  /** Pauses for explicit approval with this summary. */
  approval?: string
  /** Fails once with this transient error, then succeeds on retry. */
  retry?: string
}

type Scenario = {
  id: string
  prompt: string
  keywords: RegExp
  intent: { module: string; operation: string; filters: string[]; risk: Risk }
  steps: Step[]
  result: string
}

const SCENARIOS: Scenario[] = [
  {
    id: "failed-transactions",
    prompt: "Find all failed transactions from the last seven days",
    keywords: /transaction|payment|failed/i,
    intent: { module: "Transactions", operation: "search + analyze", filters: ["status = failed", "date ≥ today − 7d"], risk: "low" },
    steps: [
      { tool: "searchTransactions", icon: SearchIcon, detail: "Query failed transactions in the window", done: "Matching rows read back and verified", group: 0 },
      { tool: "analyzeFailedTransactions", icon: CreditCardIcon, detail: "Group failures by reason and gateway", done: "Failure reasons summarised", group: 1 },
      { tool: "navigateToPage", icon: CompassIcon, detail: "Open Transactions with the same filters", done: "Page opened, filters applied", group: 2 },
    ],
    result: "App updated: opened Transactions with status=failed, last 7 days",
  },
  {
    id: "restock",
    prompt: "Identify products with low inventory and create restocking tasks",
    keywords: /inventory|stock|restock|product/i,
    intent: { module: "Inventory", operation: "check + create tasks", filters: ["stock ≤ reorder point"], risk: "medium" },
    steps: [
      { tool: "checkInventory", icon: BoxesIcon, detail: "Find items at or below their reorder point", done: "Low-stock items confirmed against reorder points", group: 0 },
      {
        tool: "createRestockTask",
        icon: ClipboardListIcon,
        detail: "One restock task per low-stock product",
        done: "Tasks created, idempotency key recorded",
        group: 1,
        approval: "Commits purchasing work: needs your approval",
      },
      { tool: "navigateToPage", icon: CompassIcon, detail: "Open Tasks and select the new ones", done: "Page opened, new tasks selected", group: 2 },
    ],
    result: "App updated: opened Tasks with type=restock and selected the new tasks",
  },
  {
    id: "pending-orders",
    prompt: "Show pending orders and export them as CSV",
    keywords: /order|pending|csv|export/i,
    intent: { module: "Orders", operation: "search + export", filters: ["status = pending"], risk: "low" },
    steps: [
      {
        tool: "searchOrders",
        icon: ShoppingCartIcon,
        detail: "Query pending orders",
        done: "Rows read back and verified",
        group: 0,
        retry: "Database timeout. Retrying with backoff (attempt 2 of 3)",
      },
      { tool: "exportCSV", icon: FileDownIcon, detail: "Build a CSV from the result", done: "pending-orders.csv ready", group: 1 },
      { tool: "navigateToPage", icon: CompassIcon, detail: "Open Orders with the same filter", done: "Page opened, download started", group: 2 },
    ],
    result: "App updated: opened Orders with status=pending and downloaded pending-orders.csv",
  },
  {
    id: "monthly-report",
    prompt: "Generate a monthly sales report",
    keywords: /report|sales|month|revenue/i,
    intent: { module: "Reports", operation: "generate", filters: ["period = this month"], risk: "low" },
    steps: [
      { tool: "searchTransactions", icon: SearchIcon, detail: "Settled transactions this month", done: "Transactions loaded", group: 0 },
      { tool: "searchOrders", icon: PackageSearchIcon, detail: "Orders placed this month", done: "Orders loaded", group: 0 },
      { tool: "generateReport", icon: BarChart3Icon, detail: "Totals, trends and top products", done: "Report stored", group: 1 },
      { tool: "navigateToPage", icon: CompassIcon, detail: "Open the new report", done: "Report opened", group: 2 },
    ],
    result: "App updated: opened Reports with the monthly sales report selected",
  },
]

type Frame = { at: number; stage: Stage; statuses: StepStatus[]; notes: (string | null)[] }

/** Turns a scenario into timed snapshots: interpret, plan, then each group validates, runs and completes. */
function buildFrames(scenario: Scenario): Frame[] {
  const frames: Frame[] = []
  const statuses: StepStatus[] = scenario.steps.map(() => "pending")
  const notes: (string | null)[] = scenario.steps.map(() => null)
  let at = 0
  const push = (delay: number, stage: Stage) => {
    at += delay
    frames.push({ at, stage, statuses: [...statuses], notes: [...notes] })
  }
  const set = (indexes: number[], status: StepStatus, note: (step: Step) => string | null) => {
    for (const index of indexes) {
      statuses[index] = status
      notes[index] = note(scenario.steps[index])
    }
  }

  push(0, "interpreting")
  push(1100, "planned")
  const groups = [...new Set(scenario.steps.map((step) => step.group))].sort((a, b) => a - b)
  groups.forEach((group, position) => {
    const indexes = scenario.steps.flatMap((step, index) => (step.group === group ? [index] : []))
    set(indexes, "validating", () => "Checking role permission and input schema")
    push(position === 0 ? 900 : 350, "executing")

    const gated = indexes.filter((index) => scenario.steps[index].approval)
    if (gated.length > 0) {
      set(gated, "awaiting", (step) => step.approval ?? null)
      push(650, "executing")
      set(gated, "running", () => "Approved by Manager. Executing")
      set(
        indexes.filter((index) => !gated.includes(index)),
        "running",
        (step) => step.detail
      )
      push(1900, "executing")
    } else {
      set(indexes, "running", (step) => step.detail)
      push(650, "executing")
    }

    const flaky = indexes.filter((index) => scenario.steps[index].retry)
    if (flaky.length > 0) {
      set(flaky, "retrying", (step) => step.retry ?? null)
      push(800, "executing")
      set(flaky, "running", () => "Attempt 2 of 3")
      push(1300, "executing")
    }

    set(indexes, "completed", (step) => step.done)
    push(850, "executing")
  })
  push(450, "done")
  return frames
}

const FRAMES: Record<string, Frame[]> = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, buildFrames(scenario)]))

const STATUS: Record<StepStatus, { tone: Tone; label: string }> = {
  pending: { tone: "muted", label: "Pending" },
  validating: { tone: "neutral", label: "Validating" },
  running: { tone: "info", label: "Running" },
  awaiting: { tone: "warning", label: "Awaiting approval" },
  retrying: { tone: "danger", label: "Retrying" },
  completed: { tone: "success", label: "Completed" },
}

const RISK: Record<Risk, Tone> = { low: "success", medium: "warning", high: "danger" }

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function IntentDemo() {
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id)
  const [frame, setFrame] = useState<Frame>(FRAMES[SCENARIOS[0].id][0])
  const [run, setRun] = useState(0)
  const [text, setText] = useState(SCENARIOS[0].prompt)
  const [notice, setNotice] = useState<string | null>(null)
  const timers = useRef<number[]>([])

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id)
    timers.current = []
  }, [])

  const play = useCallback(
    (scenario: Scenario) => {
      clearTimers()
      const frames = FRAMES[scenario.id]
      setScenarioId(scenario.id)
      setNotice(null)
      setRun((value) => value + 1)
      if (reducedMotion()) {
        setFrame(frames[frames.length - 1])
        return
      }
      setFrame(frames[0])
      timers.current = frames.slice(1).map((next) => window.setTimeout(() => setFrame(next), next.at))
    },
    [clearTimers]
  )

  // Play the first example once on load; the server render is its first frame, so nothing jumps.
  useEffect(() => {
    const start = window.setTimeout(() => play(SCENARIOS[0]), 500)
    return () => {
      window.clearTimeout(start)
      clearTimers()
    }
  }, [play, clearTimers])

  const scenario = SCENARIOS.find((item) => item.id === scenarioId) ?? SCENARIOS[0]
  const interpreted = frame.stage !== "interpreting"
  const busy = frame.stage !== "done"

  function choose(next: Scenario) {
    setText(next.prompt)
    play(next)
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const value = text.trim()
    if (!value) return
    const exact = SCENARIOS.find((item) => item.prompt.toLowerCase() === value.toLowerCase())
    const match = exact ?? SCENARIOS.find((item) => item.keywords.test(value))
    if (match) {
      play(match)
    } else {
      clearTimers()
      setNotice("This simulation only plays the four examples above. Launch the app to run your own objective.")
    }
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border bg-background sm:rounded-xl">
      <div className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2.5">
        <div aria-hidden className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-muted-foreground/25" />
          <span className="size-2.5 rounded-full bg-muted-foreground/25" />
          <span className="size-2.5 rounded-full bg-muted-foreground/25" />
        </div>
        <p className="text-sm font-medium">Intent console</p>
        <StatusBadge tone="info" className="hidden sm:inline-flex">
          Simulation
        </StatusBadge>
        <span className="hidden text-xs text-muted-foreground md:inline">Scripted playback. No data is read or changed.</span>
        <Button variant="ghost" size="sm" className="ms-auto" onClick={() => play(scenario)}>
          <RotateCcwIcon data-icon="inline-start" />
          Replay
        </Button>
      </div>

      <div className="grid min-h-176 text-start sm:min-h-152 lg:min-h-120 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-5 border-b p-4 sm:p-5 lg:border-e lg:border-b-0">
          <div className="flex flex-col gap-2">
            <p id="intent-examples" className="text-xs font-medium text-muted-foreground">
              Try an example
            </p>
            <div role="group" aria-labelledby="intent-examples" className="flex flex-wrap gap-1.5">
              {SCENARIOS.map((item) => (
                <Button
                  key={item.id}
                  variant="outline"
                  size="xs"
                  aria-pressed={item.id === scenarioId}
                  onClick={() => choose(item)}
                  className="h-auto max-w-full py-1 text-start whitespace-normal aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                >
                  {item.prompt}
                </Button>
              ))}
            </div>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-2">
            <label htmlFor="intent-input" className="text-xs font-medium text-muted-foreground">
              Objective
            </label>
            <InputGroup className="rounded-xl bg-card">
              <InputGroupTextarea
                id="intent-input"
                rows={2}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
                placeholder="Describe what you want to get done"
                className="max-h-32 min-h-16 py-2.5"
              />
              <InputGroupAddon align="inline-end" className="self-end pb-1.5">
                <InputGroupButton type="submit" variant="default" size="icon-sm" aria-label="Run objective">
                  <ArrowUpIcon />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {notice && (
              <p role="status" className="animate-rise text-xs text-muted-foreground">
                {notice}
              </p>
            )}
          </form>

          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-(--surface-shadow)">
            <div className="flex items-center gap-2">
              <SparklesIcon className="size-4 text-primary" aria-hidden />
              <p className="text-sm font-medium">Interpreted intent</p>
              {interpreted && (
                <span className="ms-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <ShieldCheckIcon className="size-3.5" aria-hidden />
                  Schema valid
                </span>
              )}
            </div>
            {interpreted ? (
              <dl key={`intent-${run}`} className="grid animate-rise grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Module</dt>
                <dd className="font-medium">{scenario.intent.module}</dd>
                <dt className="text-muted-foreground">Operation</dt>
                <dd className="font-medium">{scenario.intent.operation}</dd>
                <dt className="text-muted-foreground">Filters</dt>
                <dd className="flex flex-wrap gap-1">
                  {scenario.intent.filters.map((filter) => (
                    <code key={filter} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">
                      {filter}
                    </code>
                  ))}
                </dd>
                <dt className="text-muted-foreground">Risk</dt>
                <dd>
                  <StatusBadge tone={RISK[scenario.intent.risk]} className="capitalize">
                    {scenario.intent.risk}
                  </StatusBadge>
                </dd>
              </dl>
            ) : (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <span className="flex gap-1" aria-hidden>
                  {[0, 150, 300].map((delay) => (
                    <span key={delay} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60 motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
                  ))}
                </span>
                Interpreting objective
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium">Workflow</p>
            {interpreted && (
              <span className="text-xs text-muted-foreground">
                <span className="num">{scenario.steps.length}</span> steps, permission-checked on the server
              </span>
            )}
            {interpreted && busy && <Spinner className="ms-auto size-3.5 text-muted-foreground" aria-label="Workflow running" />}
          </div>

          {interpreted ? (
            <ol className="flex flex-col gap-2">
              {scenario.steps.map((step, index) => {
                const status = frame.statuses[index]
                const note = frame.notes[index] ?? step.detail
                const parallel = scenario.steps.some((other, otherIndex) => otherIndex !== index && other.group === step.group)
                return (
                  <li
                    key={`${run}-${index}`}
                    style={{ transitionDelay: `${index * 70}ms` }}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border bg-card p-3 shadow-(--surface-shadow) transition-[opacity,translate,border-color] duration-300 ease-smooth-out motion-reduce:transition-none starting:translate-y-1 starting:opacity-0",
                      status === "awaiting" && "border-warning/50",
                      status === "retrying" && "border-destructive/40",
                      status === "running" && "border-info/40"
                    )}
                  >
                    <IconTile icon={step.icon} size="sm" tone={status === "completed" ? "success" : status === "pending" ? "muted" : "lead"} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="num text-xs text-muted-foreground">{index + 1}</span>
                        <span className="truncate font-mono text-sm font-medium">{step.tool}</span>
                        {parallel && <span className="rounded-sm bg-muted px-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Parallel</span>}
                      </div>
                      <p className="text-xs text-pretty text-muted-foreground">{note}</p>
                    </div>
                    <StatusBadge tone={STATUS[status].tone} dot={status !== "running" && status !== "retrying"} className="shrink-0">
                      {status === "running" || status === "retrying" ? <Spinner className="size-3" aria-hidden /> : null}
                      {STATUS[status].label}
                    </StatusBadge>
                  </li>
                )
              })}
            </ol>
          ) : (
            <ol aria-hidden className="flex flex-col gap-2">
              {[0, 1, 2].map((index) => (
                <li key={index} className="h-15 rounded-xl border border-dashed bg-muted/30" />
              ))}
            </ol>
          )}

          <div aria-live="polite" className="mt-auto min-h-12">
            {frame.stage === "done" && (
              <p key={`done-${run}`} className="flex animate-rise items-start gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-2.5 text-sm font-medium text-success">
                <CircleCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                {scenario.result}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
