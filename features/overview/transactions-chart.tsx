"use client"

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { formatDate, formatNumber } from "@/kit/data/format"

const dayLabel = (day: string) => formatDate(`${day}T12:00:00Z`, "day")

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

