"use client"

import { BotIcon, CheckCircle2Icon, CheckIcon, CreditCardIcon, DownloadIcon, HistoryIcon, LifeBuoyIcon, PackageIcon, ShieldCheckIcon, ShoppingCartIcon, SparklesIcon, TimerIcon } from "lucide-react"
import Link from "next/link"
import { useState, useSyncExternalStore } from "react"

import { HourBars } from "@/components/chronicle/charts"
import { Heatmap } from "@/components/chronicle/heatmap"
import { Button, buttonVariants } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { SUGGESTED_OBJECTIVES, WORKFLOW_STATUS } from "@/features/intent/status"
import { downloadCsv } from "@/kit/data/csv"
import { change, formatMoney, formatNumber, formatPercent } from "@/kit/data/format"
import { Segmented } from "@/kit/ui-patterns/segmented"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { PeriodHeader, Widget, WidgetHeader, WidgetValue } from "@/kit/widgets/widget"
import type { WorkflowStatus } from "@/lib/db/schema"
import { formatDurationMs } from "@/lib/metrics/format"
import { RoverStage } from "@/features/landing-3d/rover-stage"
import { workflowCaption } from "@/features/overview/workflow-caption"
import { PresentationNote, PresentationToggle } from "@/features/overview/presentation-toggle"
import { KpiStrip, LatestTransactionsWidget, MiniArea, MonthlyRevenueArea, RecognisedRevenueWidget, RevenueByChannelWidget } from "@/features/overview/revenue-pulse"
import { HEATMAP_DAYS, HEATMAP_HOURS, type DashboardData, type LatestTransaction } from "@/lib/queries/dashboard"
import { cn } from "@/lib/utils"

const RANGES: { value: DashboardData["range"]; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "month", label: "This month" },
]

/** What the signed-in user may open from here; checked on the server. */
export interface OverviewAccess {
  firstName: string
  orders: boolean
  transactions: boolean
  tickets: boolean
  inventory: boolean
  runWorkflows: boolean
}

const money = (cents: number) => formatMoney(cents, { compact: true })
/** Whole dollars with separators: $156,497. */
const wholeMoney = (cents: number) => `${cents < 0 ? "-" : ""}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const studioHref = (prompt: string) => `/studio?prompt=${encodeURIComponent(prompt)}`
const SERIES = ["bg-chart-lead", "bg-chart-2", "bg-chart-3", "bg-muted-foreground/50"]

function monthLabel(key: string, long = false) {
  return new Date(`${key}-01T12:00:00Z`).toLocaleDateString("en-US", { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" })
}

/** The greeting follows the viewer's own clock; the server render says "Welcome back". */
function useGreeting() {
  return useSyncExternalStore(
    () => () => {},
    () => {
      const hour = new Date().getHours()
      return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
    },
    () => "Welcome back"
  )
}

// ---------------------------------------------------------------------------
// Revenue, the hero
// ---------------------------------------------------------------------------

type RevenueView = "trend" | "channels"

function RevenueWidget({ data }: { data: DashboardData }) {
  const [view, setView] = useState<RevenueView>("trend")
  const { revenue } = data
  const history = revenue.history

  const exportCsv = () =>
    downloadCsv(
      "webintentos-revenue-6-months.csv",
      ["Month", "Revenue (USD)"],
      history.map((row) => [row.month, (row.cents / 100).toFixed(2)])
    )

  return (
    <Widget className="xl:col-span-2">
      <WidgetHeader
        title="Revenue"
        icon={CreditCardIcon}
        menu={
          <>
            <DropdownMenuItem onClick={exportCsv}>
              <DownloadIcon />
              Download CSV
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/reports" />}>
              <HistoryIcon />
              Open reports
            </DropdownMenuItem>
          </>
        }
      />
      <PeriodHeader
        columns={[
          {
            label: `${monthLabel(revenue.month)} so far`,
            value: wholeMoney(revenue.soFarCents),
            delta: change(revenue.soFarCents, revenue.lastMonthSameDaysCents),
            caption: `vs ${wholeMoney(revenue.lastMonthSameDaysCents)} by this day last month`,
          },
          {
            label: monthLabel(history.at(-1)!.month, true),
            value: wholeMoney(revenue.lastMonthCents),
            delta: change(revenue.lastMonthCents, revenue.monthBeforeCents),
            caption: "Month end",
          },
          {
            label: monthLabel(revenue.firstMonth, true),
            value: wholeMoney(revenue.firstMonthCents),
            delta: null,
            caption: revenue.firstMonthCents > 0 ? `${formatPercent(change(revenue.lastMonthCents, revenue.firstMonthCents) ?? 0, { signed: true })} to last month` : "No orders that month",
          },
        ]}
      />
      <div className="flex items-center justify-between gap-3 px-(--card-spacing)">
        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            Orders <span className="text-foreground">{formatNumber(revenue.ordersThisMonth)}</span>
          </span>
          <span>
            Refunded <span className="text-destructive">-{money(revenue.refundsCents)}</span>
          </span>
          <span>
            Failed payments <span className="text-destructive">{money(revenue.failedCents)}</span>
          </span>
        </div>
        <Segmented<RevenueView>
          aria-label="Revenue view"
          value={view}
          onChange={setView}
          className="w-auto shrink-0"
          options={[
            { value: "trend", label: "6 months" },
            { value: "channels", label: "By channel" },
          ]}
        />
      </div>
      {/* Both views share one minimum height and fill the card, so switching never moves the page. */}
      <div className="min-h-64 flex-1 px-(--card-spacing)">
        {view === "trend" ? (
          <MonthlyRevenueArea data={history.map((row) => ({ label: monthLabel(row.month), title: monthLabel(row.month, true), value: row.cents }))} format={money} />
        ) : revenue.channels.length === 0 ? (
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No revenue recorded this month yet.</p>
        ) : (
          <div className="flex h-full flex-col justify-center">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              {revenue.channels.map((row, index) => (
                <span key={row.channel} className={cn("h-full", SERIES[index % SERIES.length])} style={{ width: `${row.share * 100}%` }} />
              ))}
            </div>
            <table className="mt-4 w-full text-sm">
              <caption className="sr-only">Revenue by sales channel this month</caption>
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="py-2 text-start font-medium">
                    Channel
                  </th>
                  <th scope="col" className="py-2 text-end font-medium">
                    Orders
                  </th>
                  <th scope="col" className="py-2 text-end font-medium">
                    Per order
                  </th>
                  <th scope="col" className="py-2 text-end font-medium">
                    Revenue
                  </th>
                  <th scope="col" className="hidden py-2 text-end font-medium sm:table-cell">
                    Share
                  </th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {revenue.channels.map((row, index) => (
                  <tr key={row.channel} className="border-b">
                    <th scope="row" className="py-2.5 text-start font-sans font-medium capitalize">
                      <span className="flex items-center gap-2">
                        <span className={cn("size-2 rounded-full", SERIES[index % SERIES.length])} aria-hidden />
                        {row.channel}
                      </span>
                    </th>
                    <td className="py-2.5 text-end">{formatNumber(row.orders)}</td>
                    <td className="py-2.5 text-end">{wholeMoney(row.cents / Math.max(1, row.orders))}</td>
                    <td className="py-2.5 text-end">{wholeMoney(row.cents)}</td>
                    <td className="hidden py-2.5 text-end text-muted-foreground sm:table-cell">{formatPercent(row.share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Widget>
  )
}

// ---------------------------------------------------------------------------
// Right column
// ---------------------------------------------------------------------------

function OrdersByHourWidget({ data }: { data: DashboardData }) {
  const current = sum(data.ordersByHour.map((hour) => hour.current))
  const previous = sum(data.ordersByHour.map((hour) => hour.previous))
  return (
    <Widget>
      <WidgetHeader title="Orders, last 24 hours" icon={ShoppingCartIcon} />
      <WidgetValue value={formatNumber(current)} delta={change(current, previous)} caption={`vs ${formatNumber(previous)} the day before`} />
      <HourBars data={data.ordersByHour} currentLabel="Last 24h" previousLabel="Day before" className="h-20 px-(--card-spacing)" />
      <div className="flex items-center justify-between gap-3 px-(--card-spacing) text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-1.5 rounded-full bg-chart-lead" aria-hidden />
          By hour
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 border-t border-dashed border-chart-line" aria-hidden />
          Day before
        </span>
      </div>
    </Widget>
  )
}

const PAYMENT_ROWS = { succeeded: { label: "Succeeded", tone: "bg-chart-lead" }, failed: { label: "Failed", tone: "bg-destructive" }, refunded: { label: "Refunded", tone: "bg-chart-3" }, pending: { label: "Pending", tone: "bg-chart-2" } } as const

function PaymentsWidget({ data }: { data: DashboardData }) {
  const { payments } = data
  const largest = Math.max(1, ...payments.rows.map((row) => row.cents))
  return (
    <Widget>
      <WidgetHeader title="Payment success rate" icon={ShieldCheckIcon} />
      <WidgetValue
        value={payments.rate === null ? "—" : formatPercent(payments.rate, { decimals: 1 })}
        delta={payments.rate !== null && payments.previousRate !== null ? payments.rate - payments.previousRate : null}
        caption={`${monthLabel(data.revenue.month, true)}, payments that settled or failed`}
      />
      <ul className="flex flex-col gap-2.5 px-(--card-spacing) text-sm" aria-label="Payments this month by status">
        {payments.rows.map((row) => (
          <li key={row.status} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3">
            <span className="text-muted-foreground">
              {PAYMENT_ROWS[row.status].label} <span className="font-mono text-xs tabular-nums">{formatNumber(row.count)}</span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className={cn("block h-full rounded-full", PAYMENT_ROWS[row.status].tone)} style={{ width: `${(row.cents / largest) * 100}%` }} />
            </span>
            <span className="font-mono text-xs tabular-nums">{money(row.cents)}</span>
          </li>
        ))}
      </ul>
    </Widget>
  )
}

// ---------------------------------------------------------------------------
// Small widgets
// ---------------------------------------------------------------------------

function TicketsWidget({ data }: { data: DashboardData }) {
  const { tickets } = data
  return (
    <Widget>
      <WidgetHeader title="New tickets per week" icon={LifeBuoyIcon} />
      <WidgetValue value={formatNumber(tickets.thisWeek)} delta={change(tickets.thisWeek, tickets.lastWeek)} invert caption={`${formatNumber(tickets.open)} open now, ${formatNumber(tickets.urgent)} urgent, ${formatNumber(tickets.high)} high`} />
      <MiniArea data={tickets.weekly} format={(value) => `${value} new`} className="h-32 px-(--card-spacing)" />
    </Widget>
  )
}

function OrdersWeekWidget({ data }: { data: DashboardData }) {
  return (
    <Widget>
      <WidgetHeader title="New orders, last 7 days" icon={ShoppingCartIcon} />
      <WidgetValue value={formatNumber(data.ordersLast7)} delta={change(data.ordersLast7, data.ordersPrior7)} caption={`vs ${formatNumber(data.ordersPrior7)} the 7 days before`} />
      <MiniArea
        data={data.ordersDaily.map((day) => {
          const date = new Date(`${day.day}T12:00:00Z`)
          return {
            label: date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
            title: date.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }),
            value: day.value,
          }
        })}
        format={(value) => `${value} orders`}
        className="h-32 px-(--card-spacing)"
      />
    </Widget>
  )
}

function WorkflowsWidget({ data, access }: { data: DashboardData; access: OverviewAccess }) {
  const w = data.workflows
  return (
    <Widget>
      <WidgetHeader
        title="Intent workflow runs"
        icon={BotIcon}
        menu={
          <>
            {RANGES.map((range) => (
              <DropdownMenuItem key={range.value} render={<Link href={`/overview?range=${range.value}`} scroll={false} />}>
                {range.value === data.range ? <CheckIcon /> : <span className="size-4" aria-hidden />}
                {range.label}
              </DropdownMenuItem>
            ))}
          </>
        }
      />
      <WidgetValue
        value={formatNumber(w.runs)}
        delta={null}
        caption={`${w.runs === 0 ? `None started, ${data.rangeLabel.toLowerCase()}` : workflowCaption(data.rangeLabel, w)}${data.runsSince ? " (presentation mode)" : ""}`}
      />
      {w.runsAllTime === 0 ? (
        <div className="flex flex-1 flex-col items-start justify-end gap-2 px-(--card-spacing) text-xs text-muted-foreground">
          <p>Run an objective in the Intent Studio and its numbers appear here.</p>
          {access.runWorkflows && (
            <Link href="/studio" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <SparklesIcon data-icon="inline-start" />
              Open the Studio
            </Link>
          )}
        </div>
      ) : (
        <>
          <MiniArea
            data={w.daily.map((day) => {
              const date = new Date(`${day.day}T12:00:00Z`)
              return { label: date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }), title: date.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }), value: day.value }
            })}
            format={(value) => `${value} runs`}
            className="h-20 px-(--card-spacing)"
          />
          <dl className="grid grid-cols-3 gap-2 px-(--card-spacing) text-xs">
            <div className="flex flex-col gap-0.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                <TimerIcon className="size-3" aria-hidden />
                Avg time
              </dt>
              <dd className="font-mono tabular-nums">{formatDurationMs(w.averageDurationMs) ?? "—"}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Recovered</dt>
              <dd className="font-mono tabular-nums">{formatNumber(w.retriesRecovered)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground">Awaiting</dt>
              <dd className="font-mono tabular-nums">{formatNumber(w.awaitingApproval)}</dd>
            </div>
          </dl>
        </>
      )}
    </Widget>
  )
}

function StockWidget({ data }: { data: DashboardData }) {
  const { stock } = data
  const rows = [
    { label: "In stock", value: stock.ok, tone: "bg-chart-lead" },
    { label: "Low", value: stock.low, tone: "bg-chart-3" },
    { label: "Out", value: stock.out, tone: "bg-destructive" },
  ]
  return (
    <Widget>
      <WidgetHeader title="Stock health" icon={PackageIcon} />
      <WidgetValue value={stock.products ? formatPercent(stock.ok / stock.products) : "—"} delta={null} caption={`${formatNumber(stock.ok)} of ${formatNumber(stock.products)} products above reorder point`} />
      <ul className="flex flex-col gap-2.5 px-(--card-spacing) text-sm" aria-label="Products by stock state">
        {rows.map((row) => (
          <li key={row.label} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3">
            <span className="text-muted-foreground">{row.label}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className={cn("block h-full rounded-full", row.tone)} style={{ width: `${(row.value / Math.max(1, stock.products)) * 100}%` }} />
            </span>
            <span className="font-mono text-xs tabular-nums">{formatNumber(row.value)}</span>
          </li>
        ))}
      </ul>
      <p className="px-(--card-spacing) text-xs text-muted-foreground">
        <span className="font-mono text-foreground tabular-nums">{stock.withoutTask}</span> low or out products have no open restock task.
      </p>
    </Widget>
  )
}

// ---------------------------------------------------------------------------
// Needs attention and order activity
// ---------------------------------------------------------------------------

const RESTOCK_PROMPT = "Identify products with low inventory and create restocking tasks."

function AttentionWidget({ data, access }: { data: DashboardData; access: OverviewAccess }) {
  const items = data.attention
  const total = data.stock.low + data.stock.out
  return (
    <Widget className="gap-0 xl:col-span-2">
      <WidgetHeader
        title={
          <span className="flex items-center gap-2">
            Needs attention
            <StatusBadge tone={total ? "danger" : "success"}>{total} products</StatusBadge>
          </span>
        }
        action={
          access.runWorkflows && total > 0 ? (
            <Link href={studioHref(RESTOCK_PROMPT)} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              <SparklesIcon data-icon="inline-start" />
              Plan restock
            </Link>
          ) : undefined
        }
      />
      <p className="px-(--card-spacing) pt-1 pb-3 text-sm text-muted-foreground">
        Products at or below their reorder point, emptiest first.{" "}
        {data.stock.withoutTask > 0 && (
          <>
            <span className="font-mono text-foreground tabular-nums">{data.stock.withoutTask}</span> have no restock task yet.
          </>
        )}
      </p>
      {items.length === 0 ? (
        <div className="mx-(--card-spacing) mb-(--card-spacing) flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center">
          <CheckCircle2Icon className="size-5 text-muted-foreground" aria-hidden />
          <p className="text-sm font-medium">Nothing needs you</p>
          <p className="text-xs text-muted-foreground">Every product is above its reorder point.</p>
        </div>
      ) : (
        <ul className="flex flex-col border-t">
          {items.map((item) => {
            const out = item.available <= 0
            return (
              <li key={item.id} className="flex items-center gap-3 border-b px-(--card-spacing) py-3 last:border-b-0">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", out ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
                  <PackageIcon className="size-4" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{item.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    <span className="font-mono">{item.sku}</span> · {item.category}
                    {item.openRestockTasks > 0 && ` · ${item.openRestockTasks} restock task${item.openRestockTasks === 1 ? "" : "s"} open`}
                  </span>
                </div>
                <div className="hidden lg:block">{out ? <StatusBadge tone="danger">Out of stock</StatusBadge> : <StatusBadge tone="warning">Low stock</StatusBadge>}</div>
                <div className="hidden w-24 text-end font-mono text-sm tabular-nums md:block">
                  <span className={out ? "text-destructive" : undefined}>{item.available}</span>
                  <span className="text-muted-foreground"> / {item.reorderPoint}</span>
                </div>
                {access.inventory && (
                  <Link href={`/inventory?open=${item.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-24 shrink-0")}>
                    Open
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Widget>
  )
}

function ActivityWidget({ data }: { data: DashboardData }) {
  const { values, total, weekdayShare } = data.heatmap
  const cells = values.flatMap((row, y) => row.map((value, x) => ({ x, y, value })))
  const peak = cells.reduce((best, cell) => (cell.value > best.value ? cell : best), cells[0])
  return (
    <Widget>
      <WidgetHeader title="Order activity" icon={ShoppingCartIcon} />
      <WidgetValue value={formatNumber(total)} delta={null} caption="orders in the last 4 weeks, by UTC hour" />
      <Heatmap rows={HEATMAP_DAYS} columns={HEATMAP_HOURS} values={values} format={(value) => `${formatNumber(value)} orders`} label="Orders by weekday and two-hour block" className="max-w-2xl px-(--card-spacing)" />
      <dl className="grid grid-cols-2 gap-3 px-(--card-spacing) text-xs">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">Busiest</dt>
          <dd className="font-mono tabular-nums">{total ? `${HEATMAP_DAYS[peak.y]} ${HEATMAP_HOURS[peak.x]}` : "—"}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">On weekdays</dt>
          <dd className="font-mono tabular-nums">{weekdayShare === null ? "—" : formatPercent(weekdayShare)}</dd>
        </div>
      </dl>
    </Widget>
  )
}

function RecentRunsWidget({ data, access }: { data: DashboardData; access: OverviewAccess }) {
  return (
    <Widget className="gap-0 xl:col-span-2">
      <WidgetHeader
        title="Recent intent activity"
        icon={HistoryIcon}
        action={
          <div className="flex items-center gap-1">
            <PresentationToggle since={data.runsSince} />
            {data.recent.length > 0 && access.runWorkflows && (
              <Link href="/history" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                History
              </Link>
            )}
          </div>
        }
      />
      {data.runsSince && <PresentationNote since={data.runsSince} />}
      {data.recent.length === 0 ? (
        <p className="px-(--card-spacing) py-6 text-sm text-muted-foreground">{data.runsSince ? "No runs since presentation mode started." : "No runs yet."}</p>
      ) : (
        <ul className="mt-2 flex flex-col border-t">
          {data.recent.map((run) => {
            const visual = WORKFLOW_STATUS[run.status as WorkflowStatus] ?? { label: run.status, tone: "neutral" as const }
            return (
              <li key={run.id} className="flex items-center gap-3 border-b px-(--card-spacing) py-2.5 last:border-b-0">
                {access.runWorkflows ? (
                  <Link href={`/history?run=${run.id}`} className="min-w-0 flex-1 truncate text-sm hover:underline">
                    {run.command}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-sm">{run.command}</span>
                )}
                {/* Which interpreter read the command: a rule-based run is never labelled as AI. */}
                <span className="shrink-0 text-xs text-muted-foreground" title={run.interpreter === "rules" ? "Read by the deterministic rule interpreter" : `Read by ${run.interpreter.replace(/^llm:/, "")}`}>
                  {run.interpreter === "rules" ? "Rules" : "Model"}
                </span>
                <StatusBadge tone={visual.tone}>{visual.label}</StatusBadge>
              </li>
            )
          })}
        </ul>
      )}
    </Widget>
  )
}

function QuickCommandsWidget() {
  return (
    <Widget>
      <WidgetHeader title="Quick commands" icon={SparklesIcon} />
      <p className="px-(--card-spacing) text-xs text-muted-foreground">Opens the Intent Studio with the objective filled in. Nothing runs until you start it.</p>
      <ul className="flex flex-col gap-1.5 px-(--card-spacing)">
        {SUGGESTED_OBJECTIVES.slice(0, 4).map((objective) => (
          <li key={objective}>
            <Link href={studioHref(objective)} className="block truncate rounded-md border px-3 py-2 text-sm transition-colors hover:bg-muted">
              {objective}
            </Link>
          </li>
        ))}
      </ul>
    </Widget>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function OverviewPage({ data, access, transactions }: { data: DashboardData; access: OverviewAccess; transactions: LatestTransaction[] }) {
  const greeting = useGreeting()
  const today = new Date(data.now).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

  const exportReport = () =>
    downloadCsv(
      "webintentos-overview.csv",
      ["Metric", "Value"],
      [
        [`Revenue ${data.revenue.month} so far (USD)`, (data.revenue.soFarCents / 100).toFixed(2)],
        ["Revenue last month (USD)", (data.revenue.lastMonthCents / 100).toFixed(2)],
        ["Orders this month", data.revenue.ordersThisMonth],
        ["Orders, last 7 days", data.ordersLast7],
        ["Payment success rate this month", data.payments.rate === null ? "" : data.payments.rate.toFixed(4)],
        ["Open support tickets", data.tickets.open],
        ["Low-stock products", data.stock.low],
        ["Out-of-stock products", data.stock.out],
        ["Active customers", data.header.activeCustomers],
        [`Intent workflow runs (${data.rangeLabel})${data.runsSince ? " since presentation mode started" : ""}`, data.workflows.runs],
        ...data.revenue.history.map((row) => [`Revenue ${row.month} (USD)`, (row.cents / 100).toFixed(2)] as [string, string]),
      ]
    )

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="overview-title"
        className="relative isolate grid overflow-hidden rounded-[1.375rem] border border-highlight-foreground/10 bg-[radial-gradient(ellipse_at_82%_40%,color-mix(in_oklab,var(--highlight)_55%,white)_0%,var(--highlight)_40%,color-mix(in_oklab,var(--highlight)_86%,black)_100%)] text-highlight-foreground shadow-(--surface-shadow-raised) lg:grid-cols-[1.05fr_1fr]"
      >
        <div className="relative z-10 flex flex-col justify-center gap-3 p-6 sm:p-7">
          <p className="flex items-center gap-2 text-[0.6875rem] font-bold tracking-[0.16em] text-highlight-foreground/70 uppercase">
            <span aria-hidden>✳</span> Mission control · {today}
          </p>
          <h1 id="overview-title" className="font-heading text-4xl leading-[0.95] font-black tracking-tighter text-balance sm:text-5xl">
            {greeting},
            <br />
            <em>{access.firstName}.</em>
          </h1>
          <p className="max-w-md text-sm text-highlight-foreground/80">
            <span className="font-mono tabular-nums">{formatNumber(data.header.ordersToday)}</span> orders today,{" "}
            <span className="font-mono tabular-nums">{formatNumber(data.header.openTickets)}</span> open tickets across{" "}
            <span className="font-mono tabular-nums">{formatNumber(data.header.activeCustomers)}</span> active customers. Your next action is one intent away.
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            {access.runWorkflows && (
              <Link
                href="/studio"
                className={cn(
                  buttonVariants(),
                  "bg-highlight-foreground text-highlight shadow-[0_4px_0_color-mix(in_oklab,var(--highlight-foreground)_45%,var(--highlight))] transition-transform hover:-translate-y-0.5 hover:bg-highlight-foreground/90 active:translate-y-0.5 active:shadow-none"
                )}
              >
                <SparklesIcon data-icon="inline-start" />
                Open Intent Studio
              </Link>
            )}
            <Button
              variant="outline"
              className="border-highlight-foreground/40 bg-transparent text-highlight-foreground hover:bg-highlight-foreground/10 hover:text-highlight-foreground dark:bg-transparent dark:hover:bg-highlight-foreground/10"
              onClick={exportReport}
            >
              <DownloadIcon data-icon="inline-start" />
              Download report
            </Button>
          </div>
        </div>
        <div className="relative isolate min-h-60 lg:min-h-64">
          <span
            aria-hidden
            className="pointer-events-none absolute top-[4%] left-[8%] -z-10 -rotate-11 text-[clamp(6rem,13vw,13rem)] leading-[0.9] font-black tracking-tighter text-highlight-foreground/8 italic select-none"
          >
            GO!
          </span>
          <span aria-hidden className="pointer-events-none absolute top-4 right-4 font-mono text-[0.625rem] tracking-widest text-highlight-foreground/55">
            WI–01 / INTERACTIVE MODEL
          </span>
          <RoverStage
            className="absolute inset-0"
            canvasClassName="size-full cursor-grab touch-pan-y outline-none focus-visible:rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-highlight-foreground/60 focus-visible:outline-dashed active:cursor-grabbing"
            fallbackClassName="grid size-full place-items-center text-7xl font-black italic"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute right-4 bottom-4 rounded-full border border-highlight-foreground/15 bg-highlight-foreground/8 px-2.5 py-1 text-[0.625rem] font-bold tracking-wider"
          >
            ↔ DRAG TO ROTATE
          </span>
        </div>
      </section>
      <KpiStrip data={data} />
      <div className="grid gap-4 xl:grid-cols-3">
        <RecognisedRevenueWidget data={data} />
        <div className="grid content-start gap-4 lg:grid-cols-2 xl:grid-cols-1">
          <RevenueByChannelWidget data={data} />
          {access.transactions && <LatestTransactionsWidget transactions={transactions} now={data.now} />}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <RevenueWidget data={data} />
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-1">
          <OrdersByHourWidget data={data} />
          <PaymentsWidget data={data} />
        </div>
      </div>
      {/* Four small cards: two by two until there is room for a row of four. */}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-4">
        <TicketsWidget data={data} />
        <OrdersWeekWidget data={data} />
        <WorkflowsWidget data={data} access={access} />
        <StockWidget data={data} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <AttentionWidget data={data} access={access} />
        <ActivityWidget data={data} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <RecentRunsWidget data={data} access={access} />
        {access.runWorkflows && <QuickCommandsWidget />}
      </div>
    </div>
  )
}
