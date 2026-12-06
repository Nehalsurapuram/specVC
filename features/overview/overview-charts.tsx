"use client"

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { Dumbbell, TrendBars } from "@/components/chronicle/charts"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { formatDate, formatMoney, formatNumber } from "@/kit/data/format"

/**
 * The Overview's charts. They take plain rows from the server component and
 * own their formatting here, because functions cannot cross into the client.
 */

const money = (cents: number) => formatMoney(cents, { compact: true })
const dayLabel = (day: string) => formatDate(`${day}T00:00:00Z`, "day")

export function RevenueTrendChart({ data, label, previousLabel }: { data: { day: string; revenueCents: number; previousCents: number }[]; label: string; previousLabel: string }) {
  return (
    <TrendBars
      className="h-64"
      label={label}
      previousLabel={previousLabel}
      format={money}
      data={data.map((row) => ({ label: dayLabel(row.day), title: formatDate(`${row.day}T00:00:00Z`, "date"), value: row.revenueCents, previous: row.previousCents }))}
    />
  )
}

const TRANSACTION_CONFIG = {
  succeeded: { label: "Succeeded", color: "var(--chart-1)" },
  pending: { label: "Pending", color: "var(--chart-3)" },
  refunded: { label: "Refunded", color: "var(--chart-2)" },
  failed: { label: "Failed", color: "var(--destructive)" },
} satisfies ChartConfig

export function TransactionsChart({ data }: { data: { day: string; succeeded: number; failed: number; pending: number; refunded: number }[] }) {
  const rows = data.map((row) => ({ ...row, label: dayLabel(row.day) }))
  return (
    <ChartContainer config={TRANSACTION_CONFIG} className="aspect-auto h-64 w-full">
      <BarChart data={rows} margin={{ top: 8, left: 0, right: 8, bottom: 0 }} barCategoryGap="18%">
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} minTickGap={32} className="font-mono" />
        <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} tickFormatter={(value: number) => formatNumber(value, { compact: true })} className="font-mono" />
        <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="succeeded" stackId="txn" fill="var(--color-succeeded)" />
        <Bar dataKey="pending" stackId="txn" fill="var(--color-pending)" />
        <Bar dataKey="refunded" stackId="txn" fill="var(--color-refunded)" />
        <Bar dataKey="failed" stackId="txn" fill="var(--color-failed)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  )
}

export function TopProductsChart({ data, previousLabel }: { data: { name: string; sku: string; revenueCents: number; previousRevenueCents: number }[]; previousLabel: string }) {
  return (
    <Dumbbell
      className="h-64"
      format={money}
      previousLabel={previousLabel}
      data={data.map((product) => ({ label: product.name.length > 18 ? `${product.name.slice(0, 17)}…` : product.name, title: `${product.name} (${product.sku})`, value: product.revenueCents, previous: product.previousRevenueCents }))}
    />
  )
}
