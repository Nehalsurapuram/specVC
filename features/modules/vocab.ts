import type { FacetOption } from "@/kit/data-table/faceted-filter"
import type { Tone } from "@/kit/ui-patterns/status-badge"
import {
  CUSTOMER_SEGMENTS,
  CUSTOMER_STATUSES,
  ORDER_CHANNELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  ROLE_IDS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  USER_STATUSES,
} from "@/lib/domain/vocab"

/**
 * Labels and badge tones for every status vocabulary the module screens show.
 * The vocabularies come from the database schema, so a new status there shows
 * up here as a type error instead of a blank badge.
 */
export interface StatusMeta {
  label: string
  tone: Tone
}

export type MetaMap = Record<string, StatusMeta>

/** "mid_market" → "Mid market". */
export function humanize(value: string): string {
  const text = value.replace(/_/g, " ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The label and tone for a value, falling back to a neutral badge for anything unknown. */
export function metaOf(map: MetaMap, value: string): StatusMeta {
  return map[value] ?? { label: humanize(value), tone: "neutral" }
}

/** Faceted-filter options for a vocabulary, in its declared order. */
export function optionsOf(values: readonly string[], map: MetaMap): FacetOption[] {
  return values.map((value) => ({ value, label: metaOf(map, value).label }))
}

type Vocab<T extends readonly string[]> = Record<T[number], StatusMeta>

export const ORDER_STATUS: Vocab<typeof ORDER_STATUSES> = {
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  shipped: { label: "Shipped", tone: "neutral" },
  delivered: { label: "Delivered", tone: "success" },
  cancelled: { label: "Cancelled", tone: "muted" },
  failed: { label: "Failed", tone: "danger" },
}

export const ORDER_CHANNEL: Vocab<typeof ORDER_CHANNELS> = {
  web: { label: "Web", tone: "neutral" },
  mobile: { label: "Mobile", tone: "neutral" },
  partner: { label: "Partner", tone: "neutral" },
  sales: { label: "Sales team", tone: "neutral" },
}

export const TRANSACTION_STATUS: Vocab<typeof TRANSACTION_STATUSES> = {
  succeeded: { label: "Succeeded", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  pending: { label: "Pending", tone: "warning" },
  refunded: { label: "Refunded", tone: "info" },
}

export const TRANSACTION_TYPE: Vocab<typeof TRANSACTION_TYPES> = {
  payment: { label: "Payment", tone: "neutral" },
  refund: { label: "Refund", tone: "info" },
}

export const PAYMENT_METHOD: Vocab<typeof PAYMENT_METHODS> = {
  card: { label: "Card", tone: "neutral" },
  bank_transfer: { label: "Bank transfer", tone: "neutral" },
  wallet: { label: "Wallet", tone: "neutral" },
}

export const CUSTOMER_SEGMENT: Vocab<typeof CUSTOMER_SEGMENTS> = {
  enterprise: { label: "Enterprise", tone: "neutral" },
  mid_market: { label: "Mid-market", tone: "neutral" },
  smb: { label: "SMB", tone: "neutral" },
}

export const CUSTOMER_STATUS: Vocab<typeof CUSTOMER_STATUSES> = {
  active: { label: "Active", tone: "success" },
  at_risk: { label: "At risk", tone: "warning" },
  churned: { label: "Churned", tone: "muted" },
}

export const TICKET_STATUS: Vocab<typeof TICKET_STATUSES> = {
  open: { label: "Open", tone: "warning" },
  in_progress: { label: "In progress", tone: "info" },
  waiting: { label: "Waiting on customer", tone: "neutral" },
  resolved: { label: "Resolved", tone: "success" },
  closed: { label: "Closed", tone: "muted" },
}

export const TICKET_PRIORITY: Vocab<typeof TICKET_PRIORITIES> = {
  low: { label: "Low", tone: "muted" },
  medium: { label: "Medium", tone: "neutral" },
  high: { label: "High", tone: "warning" },
  urgent: { label: "Urgent", tone: "danger" },
}

export const TASK_STATUS: Vocab<typeof TASK_STATUSES> = {
  open: { label: "Open", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  done: { label: "Done", tone: "success" },
  cancelled: { label: "Cancelled", tone: "muted" },
}

export const TASK_PRIORITY: Vocab<typeof TASK_PRIORITIES> = TICKET_PRIORITY

export const TASK_TYPE: Vocab<typeof TASK_TYPES> = {
  restock: { label: "Restock", tone: "neutral" },
  follow_up: { label: "Follow-up", tone: "neutral" },
  investigation: { label: "Investigation", tone: "neutral" },
  general: { label: "General", tone: "neutral" },
}

export const STOCK_STATE: Record<"out" | "low" | "ok", StatusMeta> = {
  out: { label: "Out of stock", tone: "danger" },
  low: { label: "Low stock", tone: "warning" },
  ok: { label: "In stock", tone: "success" },
}

export const USER_STATUS: Vocab<typeof USER_STATUSES> = {
  active: { label: "Active", tone: "success" },
  disabled: { label: "Disabled", tone: "muted" },
}

export const ROLE_DESCRIPTIONS: Record<(typeof ROLE_IDS)[number], string> = {
  admin: "Everything, including users and permissions",
  manager: "Operational updates, reports and exports",
  viewer: "Read-only access and read-only workflows",
}

/** Product categories in the catalog (lib/db/seed-data.ts). */
export const PRODUCT_CATEGORIES = ["Accessories", "Displays", "Docking", "Furniture", "Meeting Rooms", "Networking", "Peripherals", "Power", "Printing", "Security", "Storage"] as const

export {
  CUSTOMER_SEGMENTS,
  CUSTOMER_STATUSES,
  ORDER_CHANNELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  ROLE_IDS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  USER_STATUSES,
}
