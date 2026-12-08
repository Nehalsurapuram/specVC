"use client"

import { DownloadIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/kit/data/format"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"

import type { StepView } from "./types"

/**
 * Renders a completed step's output. Every value shown comes from the stored
 * tool output (database reads), never from model-written text.
 */

type Row = Record<string, unknown>

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value)
}

function num(value: unknown): number {
  return typeof value === "number" ? value : 0
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? (value as Row[]) : []
}

function MiniTable({ columns, data, max = 8 }: { columns: { key: string; label: string; render?: (row: Row) => React.ReactNode; numeric?: boolean }[]; data: Row[]; max?: number }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">No matching records.</p>
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.key} className={column.numeric ? "text-end" : undefined}>
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.slice(0, max).map((row, index) => (
            <TableRow key={str(row.id) || index}>
              {columns.map((column) => (
                <TableCell key={column.key} className={column.numeric ? "text-end tabular-nums" : undefined}>
                  {column.render ? column.render(row) : str(row[column.key])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {data.length > max && <p className="border-t px-3 py-2 text-xs text-muted-foreground">Showing {max} of {formatNumber(data.length)} rows. The full list is on the module page.</p>}
    </div>
  )
}

function Findings({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <ul className="flex list-disc flex-col gap-1 ps-5 text-sm">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-md border bg-muted/30 px-3 py-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-base font-semibold tabular-nums">{value}</span>
    </div>
  )
}

export function StepOutput({ step }: { step: StepView }) {
  const output = step.output ?? {}
  switch (step.tool) {
    case "searchTransactions":
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Transactions" value={formatNumber(num(output.total))} />
            <Stat label="Amount" value={formatMoney(num(output.amountCents))} />
            {output.range ? <Stat label="Period" value={str((output.range as Row).label)} /> : null}
          </div>
          <MiniTable
            data={rows(output.rows)}
            columns={[
              { key: "reference", label: "Reference" },
              { key: "customerName", label: "Customer" },
              { key: "status", label: "Status" },
              { key: "failureCode", label: "Code", render: (row) => str(row.failureCode).replaceAll("_", " ") || "—" },
              { key: "amountCents", label: "Amount", numeric: true, render: (row) => formatMoney(num(row.amountCents)) },
            ]}
          />
        </div>
      )
    case "analyzeFailedTransactions":
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Failed payments" value={formatNumber(num(output.total))} />
            <Stat label="Amount at risk" value={formatMoney(num(output.amountCents))} />
            <Stat label="Period" value={str((output.range as Row | undefined)?.label)} />
          </div>
          <Findings items={(output.findings as string[]) ?? []} />
          <MiniTable data={rows(output.byCode)} columns={[{ key: "code", label: "Failure code", render: (row) => str(row.code).replaceAll("_", " ") }, { key: "count", label: "Count", numeric: true }]} />
        </div>
      )
    case "searchOrders":
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Orders" value={formatNumber(num(output.total))} />
            <Stat label="Value" value={formatMoney(num(output.valueCents))} />
          </div>
          <MiniTable
            data={rows(output.rows)}
            columns={[
              { key: "number", label: "Order" },
              { key: "customerName", label: "Customer" },
              { key: "status", label: "Status" },
              { key: "createdAt", label: "Placed", render: (row) => formatDate(str(row.createdAt)) },
              { key: "totalCents", label: "Total", numeric: true, render: (row) => formatMoney(num(row.totalCents)) },
            ]}
          />
        </div>
      )
    case "analyzeFailedOrders":
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Failed orders" value={formatNumber(num(output.total))} />
            <Stat label="Value" value={formatMoney(num(output.valueCents))} />
          </div>
          <MiniTable
            data={rows(output.causes)}
            columns={[
              { key: "cause", label: "Cause", render: (row) => str(row.cause).replaceAll("_", " ") },
              { key: "count", label: "Orders", numeric: true },
              { key: "share", label: "Share", numeric: true, render: (row) => formatPercent(num(row.share)) },
              { key: "explanation", label: "Explanation" },
            ]}
          />
        </div>
      )
    case "checkInventory":
      return (
        <MiniTable
          data={rows(output.items)}
          columns={[
            { key: "sku", label: "SKU" },
            { key: "name", label: "Product" },
            { key: "available", label: "Available", numeric: true },
            { key: "reorderPoint", label: "Reorder at", numeric: true },
            { key: "openRestockTasks", label: "Open tasks", numeric: true },
          ]}
        />
      )
    case "compareProducts":
      return (
        <MiniTable
          data={rows(output.products)}
          columns={[
            { key: "name", label: "Product" },
            { key: "unitsSold", label: "Units", numeric: true, render: (row) => formatNumber(num(row.unitsSold)) },
            { key: "revenueCents", label: "Revenue", numeric: true, render: (row) => formatMoney(num(row.revenueCents)) },
            { key: "marginRate", label: "Margin", numeric: true, render: (row) => formatPercent(num(row.marginRate)) },
            { key: "revenueShare", label: "Share", numeric: true, render: (row) => formatPercent(num(row.revenueShare)) },
            { key: "available", label: "In stock", numeric: true },
          ]}
        />
      )
    case "createRestockTask":
      return (
        <div className="flex flex-col gap-2">
          <MiniTable
            data={rows(output.created)}
            columns={[
              { key: "taskId", label: "Task" },
              { key: "sku", label: "SKU" },
              { key: "name", label: "Product" },
              { key: "quantity", label: "Quantity", numeric: true },
            ]}
          />
          {rows(output.skipped).length > 0 && <p className="text-xs text-muted-foreground">Skipped {rows(output.skipped).length}: {rows(output.skipped).map((row) => `${str(row.productId)} (${str(row.reason)})`).join(", ")}</p>}
        </div>
      )
    case "getCustomerDetails":
      return (
        <MiniTable
          data={rows(output.customers)}
          columns={[
            { key: "name", label: "Customer" },
            { key: "company", label: "Company" },
            { key: "openTickets", label: "Open tickets", numeric: true },
            { key: "lifetimeValueCents", label: "Lifetime value", numeric: true, render: (row) => formatMoney(num(row.lifetimeValueCents)) },
          ]}
        />
      )
    case "searchSupportTickets":
      return (
        <MiniTable
          data={rows(output.rows)}
          columns={[
            { key: "number", label: "Ticket" },
            { key: "customerName", label: "Customer" },
            { key: "subject", label: "Subject" },
            { key: "priority", label: "Priority" },
            { key: "status", label: "Status", render: (row) => str(row.status).replaceAll("_", " ") },
          ]}
        />
      )
    case "updateOrderStatus":
    case "updateTicketStatus":
      return (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{str(output.number)}</span>
          <StatusBadge tone="muted">{str(output.previousStatus).replaceAll("_", " ")}</StatusBadge>
          <span aria-hidden>→</span>
          <StatusBadge tone="success">{str(output.status).replaceAll("_", " ")}</StatusBadge>
        </p>
      )
    case "generateReport":
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Revenue" value={formatMoney(num(output.revenueCents))} />
            <Stat label="Orders" value={formatNumber(num(output.orders))} />
            <Stat label="Period" value={str(output.periodLabel)} />
          </div>
          <p className="text-sm">{str(output.summary)}</p>
          <Findings items={(output.highlights as string[]) ?? []} />
          <Button variant="outline" size="sm" className="self-start" render={<Link href={`/reports?report=${encodeURIComponent(str(output.reportId))}`} />} nativeButton={false}>
            Open report
          </Button>
        </div>
      )
    case "navigateToPage":
      // The destination is always one click away, also when the app was not updated automatically.
      return str(output.href).startsWith("/") ? (
        <Button variant="outline" size="sm" className="self-start" render={<Link href={str(output.href)} />} nativeButton={false}>
          Open page
        </Button>
      ) : null
    case "exportCSV":
    case "exportReportCSV":
      return (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            {str(output.filename)} · {formatNumber(num(output.rowCount))} rows{output.truncated ? " (truncated)" : ""}
          </span>
          <Button variant="outline" size="sm" render={<a href={str(output.url)} download={str(output.filename)} />} nativeButton={false}>
            <DownloadIcon data-icon="inline-start" />
            Download again
          </Button>
        </div>
      )
    default:
      return null
  }
}
