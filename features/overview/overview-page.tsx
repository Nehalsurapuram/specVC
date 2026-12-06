import { ArrowRightIcon, BotIcon, CreditCardIcon, LifeBuoyIcon, PackageIcon, ShoppingCartIcon, SparklesIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ORDER_STATUS } from "@/features/modules/vocab"
import { SUGGESTED_OBJECTIVES, WORKFLOW_STATUS } from "@/features/intent/status"
import { change, formatMoney, formatNumber, formatPercent, formatRelative } from "@/kit/data/format"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { StatCard } from "@/kit/ui-patterns/stat-card"
import { StatusBadge, type Tone } from "@/kit/ui-patterns/status-badge"
import { can } from "@/lib/auth/actor"
import type { WorkflowStatus } from "@/lib/db/schema"
import { formatDurationMs } from "@/lib/metrics/format"
import { lastSevenDays, type OverviewData } from "@/lib/queries/overview"
import type { Actor } from "@/lib/tools/types"
import { cn } from "@/lib/utils"

import { RevenueTrendChart, TopProductsChart, TransactionsChart } from "./overview-charts"
import { RangeControl } from "./range-control"

const studioHref = (prompt: string) => `/studio?prompt=${encodeURIComponent(prompt)}`

const BAR_TONE: Record<Tone, string> = {
  neutral: "bg-foreground/60",
  success: "bg-success",
  warning: "bg-warning",
  info: "bg-info",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/60",
}

/** Percentage-point difference between two rates, e.g. "+1.2 pts". */
function points(current: number | null, previous: number | null): string | null {
  if (current === null || previous === null) return null
  const diff = (current - previous) * 100
  return `${diff > 0 ? "+" : diff < 0 ? "−" : "±"}${Math.abs(diff).toFixed(1)} pts`
}

export function OverviewPage({ data, actor, now }: { data: OverviewData; actor: Actor; now: Date }) {
  const { period, current, previous, snapshot, workflows } = data
  const scopeAll = can(actor, "workflows:read_all")
  const canRun = can(actor, "workflows:execute")
  const stockAttention = snapshot.lowStock + snapshot.outOfStock
  const failedRatePoints = points(current.failedRate, previous.failedRate)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" description={`${period.label}, compared with ${period.previousLabel.toLowerCase()}. Every figure is computed from stored records.`} actions={<RangeControl value={period.range} />} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Revenue" value={formatMoney(current.revenueCents, { compact: true })} change={change(current.revenueCents, previous.revenueCents)} hint={`Processing, shipped and delivered orders. Before: ${formatMoney(previous.revenueCents, { compact: true })}`} />
        <StatCard label="Orders" value={formatNumber(current.orders)} change={change(current.orders, previous.orders)} hint={`All orders placed. Before: ${formatNumber(previous.orders)}`} />
        <StatCard
          label="Failed-payment rate"
          value={current.failedRate === null ? "—" : formatPercent(current.failedRate)}
          hint={
            current.failedRate === null
              ? "No transactions in this range"
              : `${formatNumber(current.failedTransactions)} of ${formatNumber(current.transactions)} transactions${failedRatePoints ? ` · ${failedRatePoints} vs before` : ""}`
          }
        />
        <StatCard label="Open support tickets" value={formatNumber(snapshot.unresolvedTickets)} hint={`Open, in progress or waiting now. ${formatNumber(current.ticketsOpened)} opened in range (before: ${formatNumber(previous.ticketsOpened)})`} />
        <StatCard label="Low or out of stock" value={formatNumber(stockAttention)} hint={`At or below reorder point now: ${formatNumber(snapshot.lowStock)} low, ${formatNumber(snapshot.outOfStock)} out`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Daily revenue</CardTitle>
            <CardDescription>Bars: {period.label.toLowerCase()}. Dashed line: the matching day of the period before.</CardDescription>
          </CardHeader>
          <CardContent>
            {current.revenueCents === 0 && previous.revenueCents === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">No revenue recorded in either period.</p>
            ) : (
              <RevenueTrendChart data={data.revenueByDay} label={period.label} previousLabel={period.previousLabel} />
            )}
          </CardContent>
        </Card>
        <ActionItems actor={actor} now={now} data={data} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Transactions by status</CardTitle>
            <CardDescription>
              {formatNumber(current.transactions)} transactions per day, {formatNumber(current.failedTransactions)} failed.
            </CardDescription>
          </CardHeader>
          <CardContent>{current.transactions === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">No transactions in this range.</p> : <TransactionsChart data={data.transactionsByDay} />}</CardContent>
        </Card>
        <OrderStatusCard actor={actor} rows={data.orderStatuses} />
      </div>

      <TopProductsCard data={data} />

      <section className="flex flex-col gap-4" aria-labelledby="ai-heading">
        <div className="flex flex-col gap-1">
          <h2 id="ai-heading" className="font-heading text-lg font-semibold tracking-tight">
            AI workflows
          </h2>
          <p className="text-sm text-muted-foreground">{scopeAll ? "Every user's runs" : "Your runs"} in WebIntentOS, from the workflow and step records.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2">{workflows.runs === 0 ? <NoRuns allTime={workflows.runsAllTime} awaiting={workflows.awaitingApproval} canRun={canRun} /> : <WorkflowMetricsCard data={data} />}</div>
          <RecentActivity data={data} now={now} canOpen={canRun} />
        </div>
        {canRun && <QuickCommands />}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------

function ActionItems({ actor, now, data }: { actor: Actor; now: Date; data: OverviewData }) {
  const { snapshot } = data
  const week = lastSevenDays(now)
  const items = [
    { label: "Low or out-of-stock products", count: snapshot.lowStock + snapshot.outOfStock, href: "/inventory?stock=low,out", permission: "inventory:read" as const, icon: PackageIcon },
    { label: "Unresolved support tickets", count: snapshot.unresolvedTickets, href: "/tickets?status=unresolved", permission: "tickets:read" as const, icon: LifeBuoyIcon },
    { label: "Pending orders", count: snapshot.pendingOrders, href: "/orders?status=pending", permission: "orders:read" as const, icon: ShoppingCartIcon },
    { label: "Failed transactions, last 7 days", count: snapshot.failedTransactions7d, href: `/transactions?status=failed&from=${week.fromDay}&to=${week.toDay}`, permission: "transactions:read" as const, icon: CreditCardIcon },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Action items</CardTitle>
        <CardDescription>Current counts, whatever the range.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {items.map((item) => {
          const Icon = item.icon
          const body = (
            <>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", item.count > 0 ? "bg-warning/15 text-warning-foreground dark:text-warning" : "bg-muted text-muted-foreground")}>
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
              <span className="font-mono text-sm font-medium tabular-nums">{formatNumber(item.count)}</span>
            </>
          )
          return can(actor, item.permission) ? (
            <Link key={item.label} href={item.href} className="group flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
              {body}
              <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          ) : (
            <div key={item.label} className="flex items-center gap-3 p-2">
              {body}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function OrderStatusCard({ actor, rows }: { actor: Actor; rows: OverviewData["orderStatuses"] }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0)
  const max = Math.max(1, ...rows.map((row) => row.count))
  const linkable = can(actor, "orders:read")
  return (
    <Card>
      <CardHeader>
        <CardTitle>Order status</CardTitle>
        <CardDescription>{formatNumber(total)} orders placed in this range, by current status.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {total === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No orders in this range.</p>
        ) : (
          rows.map((row) => {
            const meta = ORDER_STATUS[row.status]
            const label = linkable ? (
              <Link href={`/orders?status=${row.status}`} className="hover:underline">
                {meta.label}
              </Link>
            ) : (
              meta.label
            )
            return (
              <div key={row.status} className="grid grid-cols-[7rem_1fr_4.5rem] items-center gap-3 text-sm">
                <span className="truncate">{label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full rounded-full", BAR_TONE[meta.tone])} style={{ width: `${(row.count / max) * 100}%` }} />
                </span>
                <span className="text-end font-mono tabular-nums">
                  {formatNumber(row.count)} <span className="text-muted-foreground">{formatPercent(row.count / total, { decimals: 0 })}</span>
                </span>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}

function TopProductsCard({ data }: { data: OverviewData }) {
  const products = data.topProducts
  return (
    <Card>
      <CardHeader>
        <CardTitle>Top products</CardTitle>
        <CardDescription>By revenue from processing, shipped and delivered orders. Each column runs from the period before to this one.</CardDescription>
      </CardHeader>
      <CardContent>
        {products.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No products sold in this range.</p>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
            <TopProductsChart data={products} previousLabel={data.period.previousLabel} />
            <ol className="flex flex-col divide-y text-sm">
              {products.map((product, index) => {
                const delta = change(product.revenueCents, product.previousRevenueCents)
                return (
                  <li key={product.id} className="flex items-center gap-3 py-2">
                    <span className="w-4 font-mono text-muted-foreground tabular-nums">{index + 1}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{product.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {product.sku} · {formatNumber(product.unitsSold)} units
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-mono tabular-nums">{formatMoney(product.revenueCents, { compact: true })}</span>
                      {delta !== null && <span className={cn("font-mono text-xs tabular-nums", delta >= 0 ? "text-success" : "text-destructive")}>{formatPercent(delta, { signed: true })}</span>}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-heading text-xl font-semibold tabular-nums">{value}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </div>
  )
}

function WorkflowMetricsCard({ data }: { data: OverviewData }) {
  const w = data.workflows
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Workflow metrics</CardTitle>
        <CardDescription>Runs started {data.period.label.toLowerCase()}.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Metric label="Runs" value={formatNumber(w.runs)} hint={`${formatNumber(w.completed)} completed`} />
        <Metric label="Completion rate" value={w.completionRate === null ? "—" : formatPercent(w.completionRate)} hint={w.finished ? `Of ${formatNumber(w.finished)} runs that finished executing` : "No run has finished yet"} />
        <Metric label="Average duration" value={formatDurationMs(w.averageDurationMs) ?? "—"} hint="Completed runs, start to finish" />
        <Metric label="Retries recovered" value={formatNumber(w.retriesRecovered)} hint="Steps that failed, retried and completed" />
        <Metric label="Denied" value={formatNumber(w.denied)} hint="Stopped by a permission check" />
        <Metric label="Awaiting approval" value={formatNumber(w.awaitingApproval)} hint="Waiting for a decision now" />
      </CardContent>
    </Card>
  )
}

function NoRuns({ allTime, awaiting, canRun }: { allTime: number; awaiting: number; canRun: boolean }) {
  return (
    <Card className="h-full">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BotIcon />
          </EmptyMedia>
          <EmptyTitle>{allTime === 0 ? "No workflows yet" : "No workflows in this range"}</EmptyTitle>
          <EmptyDescription>
            {allTime === 0
              ? "Workflow metrics appear here once objectives have run. Describe what you need in plain language and WebIntentOS plans, checks and runs it."
              : `There are ${formatNumber(allTime)} runs in total, none started in this range. Pick a longer range or run something new.`}
            {awaiting > 0 && ` ${formatNumber(awaiting)} ${awaiting === 1 ? "run is" : "runs are"} awaiting approval.`}
          </EmptyDescription>
        </EmptyHeader>
        {canRun && (
          <EmptyContent>
            <Button render={<Link href="/studio" />} nativeButton={false}>
              <SparklesIcon data-icon="inline-start" />
              Open the Intent Studio
            </Button>
          </EmptyContent>
        )}
      </Empty>
    </Card>
  )
}

function RecentActivity({ data, now, canOpen }: { data: OverviewData; now: Date; canOpen: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent AI activity</CardTitle>
        <CardDescription>Latest runs, newest first.</CardDescription>
        {canOpen && data.recent.length > 0 && (
          <CardAction>
            <Button variant="ghost" size="sm" render={<Link href="/history" />} nativeButton={false}>
              History
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {data.recent.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No runs yet.</p>
        ) : (
          data.recent.map((run) => {
            const visual = WORKFLOW_STATUS[run.status as WorkflowStatus] ?? { label: run.status, tone: "neutral" as const }
            const body = (
              <>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{run.command}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatRelative(run.createdAt, now)}
                    {data.recent.some((other) => other.userName !== run.userName) ? ` · ${run.userName}` : ""}
                  </span>
                </span>
                <StatusBadge tone={visual.tone}>{visual.label}</StatusBadge>
              </>
            )
            return canOpen ? (
              <Link key={run.id} href={`/history?run=${run.id}`} className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
                {body}
              </Link>
            ) : (
              <div key={run.id} className="flex items-center gap-3 p-2">
                {body}
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}

function QuickCommands() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick commands</CardTitle>
        <CardDescription>Open the Intent Studio with an objective filled in. Nothing runs until you start it there.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {SUGGESTED_OBJECTIVES.slice(0, 4).map((objective) => (
          <Button key={objective} variant="outline" className="h-auto justify-start py-2 text-start whitespace-normal" render={<Link href={studioHref(objective)} />} nativeButton={false}>
            <SparklesIcon data-icon="inline-start" />
            {objective}
          </Button>
        ))}
      </CardContent>
    </Card>
  )
}
