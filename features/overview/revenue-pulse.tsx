"use client"

import Link from "next/link"
import { useId, useState } from "react"
import { Area, AreaChart, CartesianGrid, Line, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { Switch } from "@/components/ui/switch"
import { change, formatMoney, formatNumber, formatPercent } from "@/kit/data/format"
import type { DashboardData, LatestTransaction } from "@/lib/queries/dashboard"
import { cn } from "@/lib/utils"

/**
 * The Overview's top section: a joined KPI strip, recognised revenue for the
 * last 30 days against the 30 before, revenue by channel and the latest
 * transactions. Every figure comes from the dashboard query.
 */

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

/** "↑ +3.1%" in a chip. `good` says which direction is good news, so a fall in failures reads as positive. */
function DeltaChip({ delta, good = "up", label = "vs prev" }: { delta: number | null; good?: "up" | "down"; label?: string }) {
  if (delta === null) return <span className="font-mono text-xs text-muted-foreground">no earlier data</span>
  const positive = good === "up" ? delta >= 0 : delta <= 0
  return (
    <span className="flex flex-wrap items-center gap-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
      <span
        className={cn(
          "rounded-md px-1.5 py-0.5 font-semibold",
          positive ? "bg-highlight/35 text-foreground dark:bg-primary/15 dark:text-primary" : "bg-destructive/12 text-destructive"
        )}
      >
        {delta >= 0 ? "↑" : "↓"} {formatPercent(delta, { signed: true })}
      </span>
      {label}
    </span>
  )
}

export function KpiStrip({ data }: { data: DashboardData }) {
  const { revenue, payments, tickets } = data
  const cells = [
    {
      label: "Revenue, month to date",
      value: formatMoney(revenue.soFarCents, { compact: true }),
      delta: change(revenue.soFarCents, revenue.lastMonthSameDaysCents),
      hint: "vs last month",
    },
    { label: "Orders, last 7 days", value: formatNumber(data.ordersLast7), delta: change(data.ordersLast7, data.ordersPrior7), hint: "vs prior 7 days" },
    {
      label: "Payment success rate",
      value: payments.rate === null ? "n/a" : formatPercent(payments.rate),
      delta: payments.rate === null || payments.previousRate === null ? null : change(payments.rate, payments.previousRate),
      hint: "vs last month",
    },
    { label: "New tickets this week", value: formatNumber(tickets.thisWeek), delta: change(tickets.thisWeek, tickets.lastWeek), hint: "vs last week", good: "down" as const },
  ]
  return (
    <section aria-label="Key figures" className="grid overflow-hidden rounded-xl bg-card text-card-foreground shadow-(--surface-shadow) sm:grid-cols-2 xl:grid-cols-4">
      {cells.map((cell, index) => (
        <div
          key={cell.label}
          className={cn("flex flex-col gap-1.5 p-5", index > 0 && "border-t sm:border-t-0", index % 2 === 1 && "sm:border-s", index >= 2 && "sm:border-t xl:border-t-0", index === 2 && "xl:border-s")}
        >
          <span className="text-sm text-muted-foreground">{cell.label}</span>
          <strong className="text-3xl font-semibold tracking-tight tabular-nums">{cell.value}</strong>
          <DeltaChip delta={cell.delta} good={cell.good} label={cell.hint} />
        </div>
      ))}
    </section>
  )
}

const chartConfig = {
  average: { label: "7-day average", color: "var(--chart-lead)" },
  previousAverage: { label: "Previous period", color: "var(--muted-foreground)" },
} satisfies ChartConfig

/** Trailing 7-day mean of `values`, using only the days that exist (the first days average fewer). */
function trailingAverage(values: number[], window = 7) {
  return values.map((_, index) => {
    const slice = values.slice(Math.max(0, index - window + 1), index + 1)
    return Math.round(sum(slice) / slice.length)
  })
}

/**
 * Recognised revenue over the last 30 complete days. Single days swing hard,
 * so the line is the trailing 7-day average; the tooltip still gives each
 * day's actual revenue, and the headline total is the plain 30-day sum.
 */
export function RecognisedRevenueWidget({ data }: { data: DashboardData }) {
  const [showPrevious, setShowPrevious] = useState(true)
  const gradient = useId().replace(/:/g, "")
  const days = data.revenueDaily
  const total = sum(days.map((point) => point.cents))
  const previous = sum(days.map((point) => point.previousCents))
  // The current window's first days reach back into the previous period, which sits just before it.
  const previousSeries = days.map((point) => point.previousCents)
  const average = trailingAverage([...previousSeries, ...days.map((point) => point.cents)]).slice(days.length)
  const previousAverage = trailingAverage(previousSeries)
  const points = days.map((point, index) => ({ ...point, average: average[index], previousAverage: previousAverage[index] }))
  const ticks = points.filter((_, index) => index % 7 === 1).map((point) => point.day)
  const last = points.length - 1

  return (
    <section aria-labelledby="recognised-revenue" className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-5 text-card-foreground shadow-(--surface-shadow) xl:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h2 id="recognised-revenue" className="text-sm text-muted-foreground">
            Recognised revenue
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <strong className="text-3xl font-semibold tracking-tight tabular-nums">{formatMoney(total, { compact: true })}</strong>
            <DeltaChip delta={change(total, previous)} label="last 30 days vs the 30 before" />
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={showPrevious} onCheckedChange={setShowPrevious} />
            Previous period
          </label>
          <span className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full bg-chart-lead" aria-hidden />
              7-day average
            </span>
            {showPrevious && (
              <span className="flex items-center gap-1.5">
                <span className="w-4 border-t border-dashed border-muted-foreground" aria-hidden />
                Previous 30 days
              </span>
            )}
          </span>
        </div>
      </div>
      <ChartContainer config={chartConfig} className="aspect-auto min-h-72 w-full flex-1">
        <AreaChart data={points} margin={{ top: 12, right: 4, bottom: 0, left: 4 }}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-average)" stopOpacity={0.36} />
              <stop offset="70%" stopColor="var(--color-average)" stopOpacity={0.06} />
              <stop offset="100%" stopColor="var(--color-average)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="2 6" />
          <XAxis dataKey="day" ticks={ticks} tickFormatter={shortDay} tickLine={false} axisLine={false} tickMargin={10} className="font-mono" />
          <YAxis orientation="right" width={64} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatMoney(value, { compact: true })} className="font-mono" />
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as (typeof points)[number] | undefined
              if (!active || !row) {
                return null
              }
              return (
                <div className="grid min-w-44 gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
                  <span className="font-medium">{shortDay(row.day)}</span>
                  <TooltipRow label="Revenue that day" value={formatMoney(row.cents)} />
                  <TooltipRow label="7-day average" value={formatMoney(row.average)} />
                  {showPrevious && <TooltipRow label="Previous period avg" value={formatMoney(row.previousAverage)} />}
                </div>
              )
            }}
          />
          {showPrevious && <Line dataKey="previousAverage" type="basis" stroke="var(--color-previousAverage)" strokeDasharray="3 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
          <Area
            dataKey="average"
            type="basis"
            stroke="var(--color-average)"
            strokeWidth={2.75}
            fill={`url(#${gradient})`}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === last && props.cx !== undefined && props.cy !== undefined ? (
                <circle key="last" cx={props.cx} cy={props.cy} r={5} fill="var(--color-average)" stroke="var(--card)" strokeWidth={2} />
              ) : (
                <g key={`dot-${props.index}`} />
              )
            }
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
          />
        </AreaChart>
      </ChartContainer>
    </section>
  )
}

function TooltipRow({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </span>
  )
}

export function RevenueByChannelWidget({ data }: { data: DashboardData }) {
  const channels = data.revenue.channels
  return (
    <section aria-labelledby="revenue-by-channel" className="flex flex-col gap-4 rounded-xl bg-card p-5 text-card-foreground shadow-(--surface-shadow)">
      <h2 id="revenue-by-channel" className="text-sm text-muted-foreground">
        Revenue by channel, this month
      </h2>
      {channels.length === 0 ? (
        <p className="text-sm text-muted-foreground">No revenue recorded this month yet.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {channels.map((row, index) => (
            <li key={row.channel} className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <span className="capitalize">{row.channel.replaceAll("_", " ")}</span>
                <span className="font-mono font-semibold tabular-nums">{formatPercent(row.share, { decimals: 0 })}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className={cn("h-full rounded-full", index === 0 ? "bg-chart-lead" : "bg-muted-foreground/55")} style={{ width: `${Math.max(2, row.share * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  succeeded: { label: "SETTLED", className: "text-foreground dark:text-primary" },
  pending: { label: "PENDING", className: "text-muted-foreground" },
  failed: { label: "FAILED", className: "text-destructive" },
  refunded: { label: "REFUNDED", className: "text-muted-foreground" },
}

function ago(iso: string, now: string) {
  const minutes = Math.max(0, Math.round((new Date(now).getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h`
  return `${Math.round(minutes / 1440)}d`
}

export function LatestTransactionsWidget({ transactions, now }: { transactions: LatestTransaction[]; now: string }) {
  return (
    <section aria-labelledby="latest-transactions" className="flex flex-col rounded-xl bg-card text-card-foreground shadow-(--surface-shadow)">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
        <h2 id="latest-transactions" className="text-sm text-muted-foreground">
          Latest transactions
        </h2>
        <Link href="/transactions" className="text-xs font-medium text-foreground underline-offset-4 hover:underline">
          View all
        </Link>
      </div>
      {transactions.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No transactions yet.</p>
      ) : (
        <ul className="divide-y">
          {transactions.map((transaction) => {
            const status = STATUS_LABEL[transaction.status] ?? { label: transaction.status.toUpperCase(), className: "text-muted-foreground" }
            const negative = transaction.type === "refund"
            return (
              <li key={transaction.id}>
                <Link href={`/transactions?open=${transaction.id}`} className="flex items-start justify-between gap-3 px-5 py-3 transition-colors hover:bg-muted/50">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">{transaction.customer}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {ago(transaction.createdAt, now)} · {transaction.method.replaceAll("_", " ")}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="font-mono text-sm tabular-nums">
                      {negative ? "-" : ""}
                      {formatMoney(transaction.amountCents)}
                    </span>
                    <span className={cn("font-mono text-[0.625rem] font-bold tracking-wider", status.className)}>{status.label}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const monthlyConfig = { value: { label: "Revenue", color: "var(--chart-lead)" } } satisfies ChartConfig

/** Monthly revenue as a filled line, in the same style as the 30-day chart. The last point is marked. */
export function MonthlyRevenueArea({ data, format }: { data: { label: string; title: string; value: number }[]; format: (cents: number) => string }) {
  const gradient = useId().replace(/:/g, "")
  const last = data.length - 1
  return (
    <ChartContainer config={monthlyConfig} className="aspect-auto h-full w-full">
      <AreaChart data={data} margin={{ top: 12, right: 4, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.32} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="2 6" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} className="font-mono" />
        <YAxis orientation="right" width={64} tickLine={false} axisLine={false} tickFormatter={(value: number) => format(value)} className="font-mono" />
        <ChartTooltip
          cursor={{ strokeDasharray: "3 3" }}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => String(payload?.[0]?.payload?.title ?? "")}
              formatter={(value) => (
                <span className="flex w-full justify-between gap-4">
                  <span className="text-muted-foreground">Revenue</span>
                  <span className="font-mono tabular-nums">{formatMoney(Number(value))}</span>
                </span>
              )}
            />
          }
        />
        <Area
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={2.5}
          fill={`url(#${gradient})`}
          dot={(props: { cx?: number; cy?: number; index?: number }) =>
            props.index === last && props.cx !== undefined && props.cy !== undefined ? (
              <circle key="last" cx={props.cx} cy={props.cy} r={5} fill="var(--color-value)" stroke="var(--card)" strokeWidth={2} />
            ) : (
              <g key={`dot-${props.index}`} />
            )
          }
          activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
        />
      </AreaChart>
    </ChartContainer>
  )
}

/** A compact filled line for the small widgets (tickets, orders, runs): no Y axis, day or week labels below, the latest point marked. */
export function MiniArea({ data, format, className }: { data: { label: string; title?: string; value: number }[]; format: (value: number) => string; className?: string }) {
  const gradient = useId().replace(/:/g, "")
  const last = data.length - 1
  return (
    <div className={className}>
      <ChartContainer config={monthlyConfig} className="aspect-auto h-full w-full">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.3} />
              <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="2 6" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" className="font-mono" />
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={
              <ChartTooltipContent
                hideIndicator
                labelFormatter={(_, payload) => String(payload?.[0]?.payload?.title ?? payload?.[0]?.payload?.label ?? "")}
                formatter={(value) => <span className="font-mono tabular-nums">{format(Number(value))}</span>}
              />
            }
          />
          <Area
            dataKey="value"
            type="monotone"
            stroke="var(--color-value)"
            strokeWidth={2.25}
            fill={`url(#${gradient})`}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === last && props.cx !== undefined && props.cy !== undefined ? (
                <circle key="last" cx={props.cx} cy={props.cy} r={4} fill="var(--color-value)" stroke="var(--card)" strokeWidth={2} />
              ) : (
                <g key={`dot-${props.index}`} />
              )
            }
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
          />
        </AreaChart>
      </ChartContainer>
    </div>
  )
}
