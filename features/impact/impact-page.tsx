import { CheckCircle2Icon, GaugeIcon, KeyboardIcon, MousePointerClickIcon, ServerIcon, UsersIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDate } from "@/kit/data/format"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { cn } from "@/lib/utils"

/**
 * Impact Analytics: what scripts/benchmark/run.mjs measured, nothing else.
 * Every number on this page comes from docs/benchmarks/results.json; the page
 * computes totals and ratios from those rows and shows the method and limits
 * next to them. Re-run the script to refresh it.
 */

interface Timing {
  n: number
  mean: number
  median: number
  p95: number
  min: number
  max: number
}

interface PathResult {
  runs: number
  succeeded: number
  successRate: number | null
  interactions: number | null
  breakdown: { navigations: number; clicks: number; typed: number; keys: number } | null
  timeMs: Timing | null
}

interface TaskResult {
  id: string
  title: string
  command: string
  manual: PathResult
  studio: PathResult
  palette: PathResult
}

interface ApiScenario {
  id: string
  role: string
  expect: string
  runs: number
  asExpected: number
  planMs: Timing | null
  runMs: Timing | null
  serverMs: Timing | null
}

export interface BenchmarkResults {
  environment: { date: string; base: string; commit: string | null; node: string; os: string; cpu: string | null; cores: number; interpreter: string | null; repetitions: number }
  ui: { summary: TaskResult[] }
  api: { summary: ApiScenario[] }
  concurrency: { workflows: number; users: number; completed: number; wallMs: number; perWorkflowMs: Timing | null }
}

/** Lower-cases the first letter only, so acronyms such as CSV keep their case. */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

const PATHS = [
  { key: "manual", label: "By hand", hint: "Sidebar, filters, fields, buttons" },
  { key: "studio", label: "Intent Studio", hint: "Open the Studio, type, Enter" },
  { key: "palette", label: "⌘K palette", hint: "From any page: ⌘K, type, Enter" },
] as const

const SCENARIO_LABELS: Record<string, string> = {
  "failed-transactions": "Failed transactions, last 7 days",
  "customers-unresolved": "Customers with unresolved tickets",
  "compare-products": "Compare the top 3 products",
  "investigate-failed-orders": "Investigate failed orders",
  "report-and-csv": "Monthly report + CSV",
  "injected-failure-recovery": "Injected failure → retry → recovery",
  "cancel-approve-rollback": "Cancel order → approve → roll back",
  "viewer-write-denied": "Viewer tries to cancel an order",
  "prompt-injection-refused": "Prompt injection",
  "ambiguous-clarified": "Ambiguous request",
}

const ms = (value: number | null | undefined) => (value === null || value === undefined ? "n/a" : value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`)
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

function Stat({ icon: Icon, label, value, detail }: { icon: typeof GaugeIcon; label: string; value: string; detail: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 p-5">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="size-4" aria-hidden />
        {label}
      </span>
      <strong className="text-3xl font-semibold tracking-tight tabular-nums">{value}</strong>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </div>
  )
}

function Breakdown({ breakdown }: { breakdown: PathResult["breakdown"] }) {
  if (!breakdown) return null
  const parts = [
    breakdown.navigations && `${breakdown.navigations} address`,
    breakdown.clicks && `${breakdown.clicks} click${breakdown.clicks === 1 ? "" : "s"}`,
    breakdown.typed && `${breakdown.typed} typed`,
    breakdown.keys && `${breakdown.keys} key${breakdown.keys === 1 ? "" : "s"}`,
  ].filter(Boolean)
  return <span className="text-xs text-muted-foreground">{parts.join(" · ")}</span>
}

function TaskCard({ task }: { task: TaskResult }) {
  const max = Math.max(...PATHS.map(({ key }) => task[key].interactions ?? 0), 1)
  const fewest = Math.min(...PATHS.map(({ key }) => task[key].interactions ?? Infinity))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{task.title}</CardTitle>
        <CardDescription className="font-mono text-xs">“{task.command}”</CardDescription>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <caption className="sr-only">Interactions, time and success for {task.title} by path</caption>
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="py-2 text-start font-medium">
                Path
              </th>
              <th scope="col" className="py-2 text-start font-medium">
                Interactions
              </th>
              <th scope="col" className="py-2 ps-3 text-end font-medium whitespace-nowrap">
                Median
              </th>
              <th scope="col" className="hidden py-2 ps-3 text-end font-medium whitespace-nowrap sm:table-cell">
                p95
              </th>
              <th scope="col" className="py-2 ps-3 text-end font-medium whitespace-nowrap">
                Success
              </th>
            </tr>
          </thead>
          <tbody>
            {PATHS.map(({ key, label, hint }) => {
              const result = task[key]
              const count = result.interactions
              return (
                <tr key={key} className="border-b last:border-0">
                  <th scope="row" className="py-3 pe-3 text-start align-top font-medium">
                    <span className="block">{label}</span>
                    <span className="hidden text-xs font-normal text-muted-foreground sm:block">{hint}</span>
                  </th>
                  <td className="w-2/5 py-3 pe-3 align-top">
                    <div className="flex items-center gap-2">
                      <span className="w-5 font-mono tabular-nums">{count ?? "–"}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className={cn("h-full rounded-full", count === fewest ? "bg-chart-lead" : "bg-muted-foreground/50")} style={{ width: `${((count ?? 0) / max) * 100}%` }} />
                      </div>
                    </div>
                    <Breakdown breakdown={result.breakdown} />
                  </td>
                  <td className="py-3 ps-3 text-end align-top font-mono whitespace-nowrap tabular-nums">{ms(result.timeMs?.median)}</td>
                  <td className="hidden py-3 ps-3 text-end align-top font-mono whitespace-nowrap text-muted-foreground tabular-nums sm:table-cell">{ms(result.timeMs?.p95)}</td>
                  <td className="py-3 ps-3 text-end align-top font-mono whitespace-nowrap tabular-nums">
                    {result.succeeded}/{result.runs}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}

export function ImpactPage({ results }: { results: BenchmarkResults }) {
  const { environment: env, ui, api, concurrency } = results
  const tasks = ui.summary
  const manualTotal = sum(tasks.map((task) => task.manual.interactions ?? 0))
  const paletteTotal = sum(tasks.map((task) => task.palette.interactions ?? 0))
  const reduction = manualTotal > 0 ? (manualTotal - paletteTotal) / manualTotal : null
  const uiRuns = sum(tasks.flatMap((task) => PATHS.map(({ key }) => task[key].runs)))
  const uiSucceeded = sum(tasks.flatMap((task) => PATHS.map(({ key }) => task[key].succeeded)))
  const apiRuns = sum(api.summary.map((row) => row.runs))
  const apiExpected = sum(api.summary.map((row) => row.asExpected))
  const fewer = tasks.filter((task) => (task.palette.interactions ?? Infinity) < (task.manual.interactions ?? 0))
  const notFewer = tasks.filter((task) => !fewer.includes(task))
  const medians = tasks.flatMap((task) => PATHS.map(({ key, label }) => ({ label, task: task.title, median: task[key].timeMs?.median ?? null })))
  const slowest = medians.reduce<(typeof medians)[number] | null>((worst, entry) => (entry.median !== null && (worst === null || entry.median > (worst.median ?? 0)) ? entry : worst), null)

  return (
    <>
      <PageHeader
        title="Impact"
        description="Manual navigation against intent execution, measured in a real browser and through the API. Nothing on this page is estimated: every figure comes from the last benchmark run."
        meta={
          <span className="text-xs text-muted-foreground">
            Measured {formatDate(new Date(env.date))} · {env.repetitions} runs per path · interpreter: {env.interpreter ?? "n/a"} · commit {env.commit ?? "n/a"}
          </span>
        }
      />

      <section aria-label="Summary" className="grid overflow-hidden rounded-xl bg-card text-card-foreground shadow-(--surface-shadow) sm:grid-cols-2 xl:grid-cols-4 [&>*]:border-border sm:[&>*:nth-child(odd)]:border-e xl:[&>*]:border-e xl:[&>*:last-child]:border-e-0 [&>*:not(:last-child)]:border-b sm:[&>*:nth-last-child(-n+2)]:border-b-0 xl:[&>*]:border-b-0">
        <Stat
          icon={MousePointerClickIcon}
          label="Interactions, all four tasks"
          value={`${manualTotal} → ${paletteTotal}`}
          detail={reduction === null ? "No data" : `${Math.round(reduction * 100)}% fewer with the ⌘K palette than by hand`}
        />
        <Stat icon={CheckCircle2Icon} label="Browser runs that reached the goal" value={`${uiSucceeded}/${uiRuns}`} detail="Same end-state check for every path" />
        <Stat icon={ServerIcon} label="API scenarios as expected" value={`${apiExpected}/${apiRuns}`} detail="Including denials, refusals, approval and rollback" />
        <Stat icon={UsersIcon} label="Concurrent workflows" value={`${concurrency.completed}/${concurrency.workflows}`} detail={`${concurrency.users} users at once, ${ms(concurrency.wallMs)} wall time`} />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Scenarios through the API</CardTitle>
          <CardDescription>
            Plan is interpretation, planning and the permission check. Run is execution over the streaming endpoint, including approval and rollback where the scenario has them.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm sm:min-w-[640px]">
            <caption className="sr-only">API scenario outcomes and latency</caption>
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th scope="col" className="py-2 text-start font-medium">
                  Scenario
                </th>
                <th scope="col" className="hidden py-2 text-start font-medium sm:table-cell">
                  Role
                </th>
                <th scope="col" className="py-2 text-start font-medium">
                  Expected outcome
                </th>
                <th scope="col" className="py-2 text-end font-medium">
                  As expected
                </th>
                <th scope="col" className="hidden py-2 ps-3 text-end font-medium sm:table-cell">
                  Plan (median)
                </th>
                <th scope="col" className="hidden py-2 ps-3 text-end font-medium sm:table-cell">
                  Run (median)
                </th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {api.summary.map((row) => (
                <tr key={row.id} className="border-b last:border-0">
                  <th scope="row" className="py-2.5 pe-3 text-start font-sans font-medium">
                    {SCENARIO_LABELS[row.id] ?? row.id}
                  </th>
                  <td className="hidden py-2.5 font-sans capitalize sm:table-cell">{row.role}</td>
                  <td className="py-2.5">
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {row.expect.replaceAll("_", " ")}
                    </Badge>
                  </td>
                  <td className={cn("py-2.5 text-end", row.asExpected < row.runs && "text-destructive")}>
                    {row.asExpected}/{row.runs}
                  </td>
                  <td className="hidden py-2.5 ps-3 text-end whitespace-nowrap sm:table-cell">{ms(row.planMs?.median)}</td>
                  <td className="hidden py-2.5 ps-3 text-end whitespace-nowrap sm:table-cell">{ms(row.runMs?.median)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyboardIcon className="size-4" aria-hidden />
              What the numbers show
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
            {fewer.length > 0 && (
              <p>
                Fewer interactions with intent on <span className="text-foreground">{fewer.map((task) => lowerFirst(task.title)).join(", ")}</span>: tasks that combine several filters, fields or a follow-up action.
              </p>
            )}
            {notFewer.length > 0 && (
              <p>
                No saving on <span className="text-foreground">{notFewer.map((task) => lowerFirst(task.title)).join(", ")}</span>: the screen already has a one- or two-click control for it, and typing an objective is not shorter.
              </p>
            )}
            <p>
              {slowest && (
                <>
                  Every path finished within {ms(slowest.median)} of machine time (median; slowest: {lowerFirst(slowest.label)} on {lowerFirst(slowest.task)}), so speed is not where the paths differ.{" "}
                </>
              )}
              A person also reads and decides between manual steps; that time is not in these figures, and it is where the saving on multi-step tasks would show.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <GaugeIcon className="size-4" aria-hidden />
              How it was measured
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
            <p>
              <span className="font-mono text-xs text-foreground">scripts/benchmark/run.mjs</span> drives a headless Chromium against a production build. Every click, typed value and key press is counted as it is sent. Time runs from the first interaction until the end state is verified, with one unrecorded warm-up per path.
            </p>
            <p>
              {env.os}, {env.cpu ?? "unknown CPU"} ({env.cores} cores), Node {env.node}, local embedded database. A hosted database adds network latency to every query.
            </p>
            <p>
              Reproduce: build, start the app, then <span className="font-mono text-xs text-foreground">node scripts/benchmark/run.mjs</span>. Report: <span className="font-mono text-xs text-foreground">docs/benchmarks/REPORT.md</span>.
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
