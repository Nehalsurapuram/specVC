/**
 * Status vocabularies and allowed transitions, shared by the database schema,
 * validation, and the browser. No database imports: safe for client bundles.
 */

export const ROLE_IDS = ["admin", "manager", "viewer"] as const
export const USER_STATUSES = ["active", "disabled"] as const
export const CUSTOMER_SEGMENTS = ["enterprise", "mid_market", "smb"] as const
export const CUSTOMER_STATUSES = ["active", "at_risk", "churned"] as const
export const PRODUCT_STATUSES = ["active", "discontinued"] as const
export const ORDER_STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled", "failed"] as const
export const ORDER_CHANNELS = ["web", "mobile", "partner", "sales"] as const
export const TRANSACTION_STATUSES = ["succeeded", "failed", "pending", "refunded"] as const
export const TRANSACTION_TYPES = ["payment", "refund"] as const
export const PAYMENT_METHODS = ["card", "bank_transfer", "wallet"] as const
/** The product catalog's categories (lib/db/seed-data.ts CATALOG). */
export const PRODUCT_CATEGORIES = ["Accessories", "Displays", "Docking", "Furniture", "Meeting Rooms", "Networking", "Peripherals", "Power", "Printing", "Security", "Storage"] as const
export const TICKET_STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"] as const
export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const
export const TASK_TYPES = ["restock", "follow_up", "investigation", "general"] as const
export const TASK_STATUSES = ["open", "in_progress", "done", "cancelled"] as const
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const
export const REPORT_TYPES = ["monthly_sales", "inventory", "transactions", "support"] as const
export const RISK_LEVELS = ["low", "medium", "high"] as const
export const WORKFLOW_STATUSES = [
  "needs_clarification",
  "denied",
  "planned",
  "running",
  "verifying",
  "awaiting_approval",
  "completed",
  "failed",
  "cancelled",
  "rolled_back",
] as const
export const STEP_STATUSES = [
  "pending",
  "validating",
  "running",
  "verifying",
  "completed",
  "failed",
  "retrying",
  "skipped",
  "awaiting_approval",
  "cancelled",
  "rolled_back",
] as const
export const LOG_LEVELS = ["info", "warn", "error"] as const
export const PERMISSION_DECISIONS = ["allowed", "denied", "not_required"] as const
export const CONFIRMATION_STATUSES = ["not_required", "pending", "approved", "rejected", "expired"] as const
export const AUDIT_STATUSES = ["success", "failure", "denied", "pending", "cancelled"] as const
export const AUDIT_SOURCES = ["intent", "ui", "system"] as const

export type RoleId = (typeof ROLE_IDS)[number]
export type OrderStatus = (typeof ORDER_STATUSES)[number]
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number]
export type TicketStatus = (typeof TICKET_STATUSES)[number]
export type TicketPriority = (typeof TICKET_PRIORITIES)[number]
export type TaskStatus = (typeof TASK_STATUSES)[number]
export type RiskLevel = (typeof RISK_LEVELS)[number]
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number]
export type StepStatus = (typeof STEP_STATUSES)[number]
export type ReportType = (typeof REPORT_TYPES)[number]

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["processing", "cancelled", "failed"],
  processing: ["shipped", "cancelled", "failed"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  failed: ["pending"],
}

export const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ["in_progress", "waiting", "resolved", "closed"],
  in_progress: ["waiting", "resolved", "open"],
  waiting: ["in_progress", "resolved", "open"],
  resolved: ["closed", "open"],
  closed: [],
}
