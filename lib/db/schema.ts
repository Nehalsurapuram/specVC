import { sql } from "drizzle-orm"
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core"

/**
 * WebIntentOS relational schema (PostgreSQL, Drizzle ORM).
 *
 * Conventions:
 * - Primary keys are readable prefixed strings ("ord_0012"), so ids read well in the UI and audit trail.
 * - Money is integer cents. Timestamps are timestamptz.
 * - Statuses are text columns guarded by CHECK constraints, so a bad value can never be stored.
 * - audit_logs is append-only: a trigger (drizzle/0001_audit_append_only.sql) rejects UPDATE and DELETE.
 */

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()

/** `status IN ('a','b')` as a CHECK expression. Values are compile-time constants, never user input. */
function oneOf(column: string, values: readonly string[]) {
  return sql.raw(`${column} IN (${values.map((value) => `'${value}'`).join(", ")})`)
}

// ---------------------------------------------------------------------------
// Status vocabularies (shared with validation schemas and the UI)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Identity and access
// ---------------------------------------------------------------------------

export const roles = pgTable(
  "roles",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    rank: integer("rank").notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("roles_id_check", oneOf("id", ROLE_IDS))]
)

export const permissions = pgTable("permissions", {
  /** "<resource>:<action>", e.g. "orders:update". */
  id: text("id").primaryKey(),
  resource: text("resource").notNull(),
  action: text("action").notNull(),
  description: text("description").notNull(),
  createdAt: createdAt(),
})

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] }), index("role_permissions_permission_idx").on(t.permissionId)]
)

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    title: text("title"),
    passwordHash: text("password_hash").notNull(),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id),
    status: text("status").notNull().default("active"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`), index("users_role_idx").on(t.roleId), check("users_status_check", oneOf("status", USER_STATUSES))]
)

// ---------------------------------------------------------------------------
// Business domain
// ---------------------------------------------------------------------------

export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    company: text("company").notNull(),
    segment: text("segment").notNull(),
    status: text("status").notNull().default("active"),
    country: text("country").notNull(),
    city: text("city").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("customers_email_unique").on(sql`lower(${t.email})`),
    index("customers_name_idx").on(t.name),
    index("customers_status_idx").on(t.status),
    check("customers_segment_check", oneOf("segment", CUSTOMER_SEGMENTS)),
    check("customers_status_check", oneOf("status", CUSTOMER_STATUSES)),
  ]
)

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    priceCents: integer("price_cents").notNull(),
    costCents: integer("cost_cents").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("products_sku_unique").on(t.sku),
    index("products_category_idx").on(t.category),
    check("products_status_check", oneOf("status", PRODUCT_STATUSES)),
    check("products_price_check", sql`${t.priceCents} >= 0 AND ${t.costCents} >= 0`),
  ]
)

export const inventory = pgTable(
  "inventory",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    warehouse: text("warehouse").notNull(),
    onHand: integer("on_hand").notNull(),
    reserved: integer("reserved").notNull().default(0),
    reorderPoint: integer("reorder_point").notNull(),
    reorderQuantity: integer("reorder_quantity").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("inventory_product_unique").on(t.productId),
    check("inventory_quantities_check", sql`${t.onHand} >= 0 AND ${t.reserved} >= 0 AND ${t.reorderPoint} >= 0 AND ${t.reorderQuantity} > 0`),
  ]
)

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    number: text("number").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    status: text("status").notNull(),
    channel: text("channel").notNull(),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    itemCount: integer("item_count").notNull(),
    failureReason: text("failure_reason"),
    shippingCountry: text("shipping_country").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("orders_number_unique").on(t.number),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    index("orders_customer_idx").on(t.customerId),
    index("orders_created_idx").on(t.createdAt),
    check("orders_status_check", oneOf("status", ORDER_STATUSES)),
    check("orders_channel_check", oneOf("channel", ORDER_CHANNELS)),
    check("orders_total_check", sql`${t.totalCents} >= 0`),
  ]
)

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId), check("order_items_quantity_check", sql`${t.quantity} > 0`)]
)

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    reference: text("reference").notNull(),
    orderId: text("order_id").references(() => orders.id),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    type: text("type").notNull().default("payment"),
    status: text("status").notNull(),
    method: text("method").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    processor: text("processor").notNull(),
    failureCode: text("failure_code"),
    failureReason: text("failure_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("transactions_reference_unique").on(t.reference),
    index("transactions_status_created_idx").on(t.status, t.createdAt),
    index("transactions_customer_idx").on(t.customerId),
    index("transactions_order_idx").on(t.orderId),
    index("transactions_created_idx").on(t.createdAt),
    check("transactions_status_check", oneOf("status", TRANSACTION_STATUSES)),
    check("transactions_type_check", oneOf("type", TRANSACTION_TYPES)),
    check("transactions_method_check", oneOf("method", PAYMENT_METHODS)),
    check("transactions_amount_check", sql`${t.amountCents} >= 0`),
  ]
)

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: text("id").primaryKey(),
    number: text("number").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    orderId: text("order_id").references(() => orders.id),
    assigneeId: text("assignee_id").references(() => users.id),
    subject: text("subject").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull(),
    status: text("status").notNull(),
    priority: text("priority").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("support_tickets_number_unique").on(t.number),
    index("support_tickets_status_idx").on(t.status),
    index("support_tickets_customer_idx").on(t.customerId),
    index("support_tickets_created_idx").on(t.createdAt),
    check("support_tickets_status_check", oneOf("status", TICKET_STATUSES)),
    check("support_tickets_priority_check", oneOf("priority", TICKET_PRIORITIES)),
  ]
)

// ---------------------------------------------------------------------------
// Workflow engine
// ---------------------------------------------------------------------------

export const workflows = pgTable(
  "workflows",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    command: text("command").notNull(),
    objective: text("objective").notNull(),
    status: text("status").notNull(),
    riskLevel: text("risk_level").notNull().default("low"),
    /** The validated intent (lib/intent/schema.ts). */
    intent: jsonb("intent").notNull(),
    /** The validated plan (lib/workflow/types.ts). */
    plan: jsonb("plan").notNull(),
    /** Who interpreted the command: "rules" or "llm:<provider>:<model>". */
    interpreter: text("interpreter").notNull(),
    /** Demonstration mode: the engine injects one transient failure so recovery can be observed. */
    simulateFailure: boolean("simulate_failure").notNull().default(false),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    /** Typed application actions emitted by the run (navigation, filters, selection). */
    actions: jsonb("actions").notNull().default(sql`'[]'::jsonb`),
    result: jsonb("result"),
    error: jsonb("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("workflows_user_idx").on(t.userId),
    index("workflows_status_idx").on(t.status),
    index("workflows_created_idx").on(t.createdAt),
    check("workflows_status_check", oneOf("status", WORKFLOW_STATUSES)),
    check("workflows_risk_check", oneOf("risk_level", RISK_LEVELS)),
  ]
)

export const workflowSteps = pgTable(
  "workflow_steps",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    /** The step's id inside its plan ("s1"); dependencies refer to it. */
    stepKey: text("step_key").notNull(),
    position: integer("position").notNull(),
    tool: text("tool").notNull(),
    title: text("title").notNull(),
    input: jsonb("input").notNull(),
    dependsOn: jsonb("depends_on").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    status: text("status").notNull().default("pending"),
    riskLevel: text("risk_level").notNull(),
    requiredPermissions: jsonb("required_permissions").$type<string[]>().notNull(),
    permissionDecision: text("permission_decision").notNull(),
    requiresConfirmation: boolean("requires_confirmation").notNull().default(false),
    expectedResult: text("expected_result").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull(),
    idempotencyKey: text("idempotency_key"),
    output: jsonb("output"),
    verification: jsonb("verification"),
    error: jsonb("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
  },
  (t) => [
    uniqueIndex("workflow_steps_key_unique").on(t.workflowId, t.stepKey),
    uniqueIndex("workflow_steps_idempotency_unique").on(t.idempotencyKey),
    index("workflow_steps_workflow_idx").on(t.workflowId),
    index("workflow_steps_tool_idx").on(t.tool),
    check("workflow_steps_status_check", oneOf("status", STEP_STATUSES)),
    check("workflow_steps_risk_check", oneOf("risk_level", RISK_LEVELS)),
    check("workflow_steps_permission_check", oneOf("permission_decision", PERMISSION_DECISIONS)),
  ]
)

export const executionLogs = pgTable(
  "execution_logs",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    stepId: text("step_id").references(() => workflowSteps.id, { onDelete: "cascade" }),
    level: text("level").notNull().default("info"),
    event: text("event").notNull(),
    message: text("message").notNull(),
    data: jsonb("data"),
    createdAt: createdAt(),
  },
  (t) => [index("execution_logs_workflow_idx").on(t.workflowId, t.id), check("execution_logs_level_check", oneOf("level", LOG_LEVELS))]
)

export const confirmations = pgTable(
  "confirmations",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    stepId: text("step_id")
      .notNull()
      .references(() => workflowSteps.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    riskLevel: text("risk_level").notNull(),
    summary: text("summary").notNull(),
    details: jsonb("details"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    decidedBy: text("decided_by").references(() => users.id),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("confirmations_step_unique").on(t.stepId),
    index("confirmations_workflow_idx").on(t.workflowId),
    index("confirmations_status_idx").on(t.status),
    check("confirmations_status_check", oneOf("status", CONFIRMATION_STATUSES)),
  ]
)

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    type: text("type").notNull().default("general"),
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("medium"),
    productId: text("product_id").references(() => products.id),
    quantity: integer("quantity"),
    assigneeId: text("assignee_id").references(() => users.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    workflowId: text("workflow_id").references(() => workflows.id),
    /** Set by workflow writes so a retried or resumed step never creates the same task twice. */
    idempotencyKey: text("idempotency_key"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("tasks_idempotency_unique").on(t.idempotencyKey),
    index("tasks_status_idx").on(t.status),
    index("tasks_product_idx").on(t.productId),
    index("tasks_workflow_idx").on(t.workflowId),
    check("tasks_type_check", oneOf("type", TASK_TYPES)),
    check("tasks_status_check", oneOf("status", TASK_STATUSES)),
    check("tasks_priority_check", oneOf("priority", TASK_PRIORITIES)),
    check("tasks_quantity_check", sql`${t.quantity} IS NULL OR ${t.quantity} > 0`),
  ]
)

export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    type: text("type").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    summary: text("summary").notNull(),
    data: jsonb("data").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    workflowId: text("workflow_id").references(() => workflows.id),
    idempotencyKey: text("idempotency_key"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("reports_idempotency_unique").on(t.idempotencyKey),
    index("reports_type_idx").on(t.type),
    index("reports_created_idx").on(t.createdAt),
    check("reports_type_check", oneOf("type", REPORT_TYPES)),
    check("reports_period_check", sql`${t.periodEnd} > ${t.periodStart}`),
  ]
)

/**
 * Append-only audit trail. Never updated or deleted: the database trigger in
 * drizzle/0001_audit_append_only.sql raises on UPDATE and DELETE.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    workflowId: text("workflow_id").references(() => workflows.id),
    stepId: text("step_id"),
    userId: text("user_id").references(() => users.id),
    userRole: text("user_role"),
    source: text("source").notNull(),
    /** What happened, e.g. "workflow.planned", "tool.executed", "permission.denied". */
    action: text("action").notNull(),
    tool: text("tool"),
    command: text("command"),
    intent: jsonb("intent"),
    /** Validated parameters with sensitive fields redacted (lib/security/redact.ts). */
    params: jsonb("params"),
    permissionDecision: text("permission_decision").notNull(),
    confirmationStatus: text("confirmation_status").notNull().default("not_required"),
    previousState: jsonb("previous_state"),
    newState: jsonb("new_state"),
    status: text("status").notNull(),
    error: jsonb("error"),
    recoveryAttempts: integer("recovery_attempts").notNull().default(0),
    durationMs: integer("duration_ms"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_created_idx").on(t.createdAt),
    index("audit_logs_user_idx").on(t.userId),
    index("audit_logs_workflow_idx").on(t.workflowId),
    index("audit_logs_status_idx").on(t.status),
    index("audit_logs_action_idx").on(t.action),
    check("audit_logs_source_check", oneOf("source", AUDIT_SOURCES)),
    check("audit_logs_status_check", oneOf("status", AUDIT_STATUSES)),
    check("audit_logs_permission_check", oneOf("permission_decision", PERMISSION_DECISIONS)),
    check("audit_logs_confirmation_check", oneOf("confirmation_status", CONFIRMATION_STATUSES)),
  ]
)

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

export type UserRow = typeof users.$inferSelect
export type CustomerRow = typeof customers.$inferSelect
export type ProductRow = typeof products.$inferSelect
export type InventoryRow = typeof inventory.$inferSelect
export type OrderRow = typeof orders.$inferSelect
export type OrderItemRow = typeof orderItems.$inferSelect
export type TransactionRow = typeof transactions.$inferSelect
export type TicketRow = typeof supportTickets.$inferSelect
export type TaskRow = typeof tasks.$inferSelect
export type ReportRow = typeof reports.$inferSelect
export type WorkflowRow = typeof workflows.$inferSelect
export type WorkflowStepRow = typeof workflowSteps.$inferSelect
export type ExecutionLogRow = typeof executionLogs.$inferSelect
export type AuditLogRow = typeof auditLogs.$inferSelect
export type ConfirmationRow = typeof confirmations.$inferSelect
