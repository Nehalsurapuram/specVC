"use client"

import { DownloadIcon, InfoIcon } from "lucide-react"

import { TrendBars } from "@/components/chronicle/charts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, formatMoney, formatNumber, formatPercent, formatRelative } from "@/kit/data/format"
import { Widget, WidgetHeader, WidgetValue } from "@/kit/widgets/widget"
import { dateTime, plural } from "@/features/modules/format"
import { metaOf, ORDER_CHANNEL } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"
import type { SalesReportData } from "@/lib/queries/reports"

type Report = Resources["reports"]

/** Reads the stored `data` of a monthly sales report; null for any other shape. */
export function asSalesReport(data: unknown): SalesReportData | null {
  if (!data || typeof data !== "object") return null
  const value = data as Partial<SalesReportData>
  const ok = typeof value.revenueCents === "number" && typeof value.orders === "number" && Array.isArray(value.byDay) && Array.isArray(value.byChannel) && Array.isArray(value.topProducts) && typeof value.period === "object" && value.period !== null
  return ok ? (value as SalesReportData) : null
}

/** "2026-10-05" read at midday UTC, so no time zone moves it to the day before. */
const day = (value: string) => `${value}T12:00:00.000Z`
const compact = (cents: number) => formatMoney(cents, { compact: true })

export function ReportView({ report, canExport = false }: { report: Report; canExport?: boolean }) {
  const data = asSalesReport(report.data)

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="font-heading text-xl font-semibold tracking-tight">{report.title}</h2>
          {/* The server checks data:export and reports:read again, and refuses a report whose totals do not add up. */}
          {canExport && data && (
            <Button variant="outline" size="sm" render={<a href={`/api/export/report?id=${encodeURIComponent(report.id)}`} download />} nativeButton={false}>
              <DownloadIcon data-icon="inline-start" />
              Download CSV
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDate(report.periodStart)} to {formatDate(new Date(new Date(report.periodEnd).getTime() - 1))} · generated {formatRelative(report.createdAt)} by {report.createdByName}
          {report.workflowId && " from a workflow"}
        </p>
      </div>

      {data?.partial && (
        <Alert>
          <InfoIcon />
          <AlertTitle>Month to date</AlertTitle>
          <AlertDescription>The month was still running when this report was generated ({dateTime(report.createdAt)}). Generate it again for newer figures; the previous-period comparison uses the same number of days.</AlertDescription>
        </Alert>
      )}

      <p className="text-sm text-pretty">{report.summary}</p>

      {!data ? (
        <Alert>
          <InfoIcon />
          <AlertTitle>No charts for this report</AlertTitle>
          <AlertDescription>Only monthly sales reports have a chart view. The summary above is the full stored result.</AlertDescription>
        </Alert>
      ) : (
        <SalesReport data={data} />
      )}
    </div>
  )
}

function Kpi({ title, value, delta, invert, caption }: { title: string; value: string; delta?: number | null; invert?: boolean; caption?: string }) {
  return (
    <Widget className="gap-2">
      <WidgetHeader title={<span className="text-sm text-muted-foreground">{title}</span>} />
      <WidgetValue value={value} delta={delta} invert={invert} caption={caption} size="md" />
    </Widget>
  )
}

function SalesReport({ data }: { data: SalesReportData }) {
  const channelTotal = data.byChannel.reduce((sum, row) => sum + row.revenueCents, 0)
  const change = data.revenueChange

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi title="Revenue" value={formatMoney(data.revenueCents)} delta={change} caption="vs previous period" />
        <Kpi
          title="Change vs previous period"
          value={change === null ? "n/a" : formatPercent(change, { signed: true })}
          caption={data.previousRevenueCents > 0 ? `Previous: ${formatMoney(data.previousRevenueCents)}` : "No revenue in the previous period"}
        />
        <Kpi title="Orders" value={formatNumber(data.orders)} caption="processing, shipped or delivered" />
        <Kpi title="Average order" value={formatMoney(data.averageOrderCents)} />
        <Kpi title="Payment success rate" value={data.paymentSuccessRate === null ? "n/a" : formatPercent(data.paymentSuccessRate)} caption={`${plural(data.failedPayments, "failed payment")}`} />
        <Kpi title="Failed orders" value={formatNumber(data.failedOrders)} caption={`${plural(data.cancelledOrders, "cancellation")}`} />
        <Kpi title="Refunds" value={formatMoney(data.refundsCents)} caption={data.revenueCents > 0 ? `${formatPercent(data.refundsCents / data.revenueCents)} of revenue` : undefined} />
        <Kpi title="Top product" value={data.topProducts[0] ? compact(data.topProducts[0].revenueCents) : "n/a"} caption={data.topProducts[0]?.name} />
      </div>

      <Widget>
        <WidgetHeader title="Daily revenue" />
        {data.byDay.length === 0 ? (
          <p className="px-(--card-spacing) text-sm text-muted-foreground">No orders in this period.</p>
        ) : (
          <TrendBars
            className="h-64 px-(--card-spacing)"
            label="Revenue"
            showPrevious={false}
            format={compact}
            data={data.byDay.map((row) => ({ label: formatDate(day(row.day), "day"), title: `${formatDate(day(row.day))} · ${plural(row.orders, "order")}`, value: row.revenueCents }))}
          />
        )}
      </Widget>

      <div className="grid gap-3 lg:grid-cols-2">
        <Widget>
          <WidgetHeader title="Revenue by channel" />
          <ul className="flex flex-col gap-3 px-(--card-spacing)">
            {data.byChannel.length === 0 && <li className="text-sm text-muted-foreground">No revenue in this period.</li>}
            {data.byChannel.map((row) => {
              const share = channelTotal > 0 ? row.revenueCents / channelTotal : 0
              return (
                <li key={row.channel} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span>{metaOf(ORDER_CHANNEL, row.channel).label}</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(row.revenueCents)} <span className="text-xs text-muted-foreground">· {plural(row.orders, "order")} · {formatPercent(share)}</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted" role="presentation">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(share * 100, 1)}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        </Widget>

        <Widget>
          <WidgetHeader title="Top products" />
          {data.topProducts.length === 0 ? (
            <p className="px-(--card-spacing) text-sm text-muted-foreground">No products sold in this period.</p>
          ) : (
            <div className="px-(--card-spacing)">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-end">Units</TableHead>
                    <TableHead className="text-end">Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.topProducts.map((product, index) => (
                    <TableRow key={product.sku}>
                      <TableCell className="max-w-56">
                        <span className="flex items-center gap-2">
                          <span className="w-4 font-mono text-xs text-muted-foreground">{index + 1}</span>
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate">{product.name}</span>
                            <span className="font-mono text-xs text-muted-foreground">{product.sku}</span>
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="text-end font-mono tabular-nums">{formatNumber(product.unitsSold)}</TableCell>
                      <TableCell className="text-end font-mono tabular-nums">{formatMoney(product.revenueCents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Widget>
      </div>
    </>
  )
}
