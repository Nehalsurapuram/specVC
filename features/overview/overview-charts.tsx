"use client"

import dynamic from "next/dynamic"

import { Dumbbell, TrendBars } from "@/components/chronicle/charts"
import { formatDate, formatMoney } from "@/kit/data/format"

/**
 * The Overview's charts. They take plain rows from the server component and
 * own their formatting here, because functions cannot cross into the client.
 */

const money = (cents: number) => formatMoney(cents, { compact: true })
const dayLabel = (day: string) => formatDate(`${day}T12:00:00Z`, "day")

export function RevenueTrendChart({ data, label, previousLabel }: { data: { day: string; revenueCents: number; previousCents: number }[]; label: string; previousLabel: string }) {
  return (
    <TrendBars
      className="h-64"
      label={label}
      previousLabel={previousLabel}
      format={money}
      data={data.map((row) => ({ label: dayLabel(row.day), title: formatDate(`${row.day}T12:00:00Z`, "date"), value: row.revenueCents, previous: row.previousCents }))}
    />
  )
}

/** Recharts is loaded after paint, like the Kit charts; the box keeps its size meanwhile. */
export const TransactionsChart = dynamic(() => import("./transactions-chart").then((module) => module.TransactionsChart), { ssr: false, loading: () => <div className="h-64 w-full" /> })

export function TopProductsChart({ data, previousLabel }: { data: { name: string; sku: string; revenueCents: number; previousRevenueCents: number }[]; previousLabel: string }) {
  return (
    <Dumbbell
      className="h-64"
      format={money}
      previousLabel={previousLabel}
      data={data.map((product) => ({ label: product.name.length > 14 ? `${product.name.slice(0, 13)}…` : product.name, title: `${product.name} (${product.sku})`, value: product.revenueCents, previous: product.previousRevenueCents }))}
    />
  )
}
