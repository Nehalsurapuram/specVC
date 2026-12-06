import type { Permission } from "@/lib/auth/permissions"
import type { Database } from "@/lib/db/client"

import { listQueryFromParams, type ListResult, type ParsedListQuery } from "./common"
import { listCustomers } from "./customers"
import { listInventory } from "./inventory"
import { listOrders } from "./orders"
import { listTickets } from "./tickets"
import { listTransactions } from "./transactions"

export const EXPORT_LIMIT = 5000

interface ExportSpec {
  permission: Permission
  list: (db: Database, query: ParsedListQuery) => Promise<ListResult<Record<string, unknown>>>
  columns: { key: string; header: string; format?: (value: unknown) => string }[]
}

const cents = (value: unknown) => (typeof value === "number" ? (value / 100).toFixed(2) : "")
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : typeof value === "string" ? value : "")

/** What each module exports, with fixed columns. Exports run the same list queries as the pages. */
export const EXPORTS = {
  transactions: {
    permission: "transactions:read",
    list: listTransactions as ExportSpec["list"],
    columns: [
      { key: "reference", header: "Reference" },
      { key: "createdAt", header: "Date", format: iso },
      { key: "customerName", header: "Customer" },
      { key: "orderNumber", header: "Order" },
      { key: "type", header: "Type" },
      { key: "status", header: "Status" },
      { key: "method", header: "Method" },
      { key: "amountCents", header: "Amount (USD)", format: cents },
      { key: "processor", header: "Processor" },
      { key: "failureCode", header: "Failure code" },
      { key: "failureReason", header: "Failure reason" },
    ],
  },
  orders: {
    permission: "orders:read",
    list: listOrders as ExportSpec["list"],
    columns: [
      { key: "number", header: "Order" },
      { key: "createdAt", header: "Date", format: iso },
      { key: "customerName", header: "Customer" },
      { key: "customerCompany", header: "Company" },
      { key: "status", header: "Status" },
      { key: "channel", header: "Channel" },
      { key: "itemCount", header: "Items" },
      { key: "totalCents", header: "Total (USD)", format: cents },
      { key: "shippingCountry", header: "Ship to" },
      { key: "failureReason", header: "Failure reason" },
    ],
  },
  customers: {
    permission: "customers:read",
    list: listCustomers as ExportSpec["list"],
    columns: [
      { key: "name", header: "Name" },
      { key: "email", header: "Email" },
      { key: "company", header: "Company" },
      { key: "segment", header: "Segment" },
      { key: "status", header: "Status" },
      { key: "country", header: "Country" },
      { key: "openTickets", header: "Open tickets" },
      { key: "orderCount", header: "Orders" },
      { key: "lifetimeValueCents", header: "Lifetime value (USD)", format: cents },
    ],
  },
  inventory: {
    permission: "inventory:read",
    list: listInventory as ExportSpec["list"],
    columns: [
      { key: "sku", header: "SKU" },
      { key: "name", header: "Product" },
      { key: "category", header: "Category" },
      { key: "onHand", header: "On hand" },
      { key: "reserved", header: "Reserved" },
      { key: "available", header: "Available" },
      { key: "reorderPoint", header: "Reorder point" },
      { key: "reorderQuantity", header: "Reorder quantity" },
      { key: "stockState", header: "Stock" },
    ],
  },
  tickets: {
    permission: "tickets:read",
    list: listTickets as ExportSpec["list"],
    columns: [
      { key: "number", header: "Ticket" },
      { key: "createdAt", header: "Opened", format: iso },
      { key: "customerName", header: "Customer" },
      { key: "subject", header: "Subject" },
      { key: "category", header: "Category" },
      { key: "status", header: "Status" },
      { key: "priority", header: "Priority" },
      { key: "assigneeName", header: "Assignee" },
    ],
  },
} satisfies Record<string, ExportSpec>

export type ExportResource = keyof typeof EXPORTS
export const EXPORT_RESOURCES = Object.keys(EXPORTS) as [ExportResource, ...ExportResource[]]

/** CSV cell: quoted, and prefixed when it could be read as a spreadsheet formula (CSV injection). */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) || safe !== value ? `"${safe.replaceAll('"', '""')}"` : safe
}

export async function buildCsv(db: Database, resource: ExportResource, params: Record<string, string>): Promise<{ csv: string; rows: number; total: number }> {
  const spec: ExportSpec = EXPORTS[resource]
  const result = await spec.list(db, listQueryFromParams(params, EXPORT_LIMIT))
  const lines = [spec.columns.map((column) => csvCell(column.header)).join(",")]
  for (const row of result.rows) {
    lines.push(spec.columns.map((column) => csvCell(column.format ? column.format(row[column.key]) : row[column.key] == null ? "" : String(row[column.key]))).join(","))
  }
  return { csv: `${lines.join("\r\n")}\r\n`, rows: result.rows.length, total: result.total }
}

export async function countExport(db: Database, resource: ExportResource, params: Record<string, string>): Promise<number> {
  const spec: ExportSpec = EXPORTS[resource]
  return (await spec.list(db, listQueryFromParams(params, 1))).total
}
