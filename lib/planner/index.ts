import type { PageId } from "@/lib/app-actions/schema"
import { PAGE_IDS } from "@/lib/app-actions/schema"
import type { Permission } from "@/lib/auth/permissions"
import type { RiskLevel } from "@/lib/db/schema"
import type { Intent, ProposedStep } from "@/lib/intent/schema"
import { getTool } from "@/lib/tools/registry"
import { needsConfirmation, requiredPermissions, riskFor, type Actor, type AnyTool } from "@/lib/tools/types"
import { collectRefs, parseRef, STEP_KEY, type Plan, type PlanStep } from "@/lib/workflow/types"

/**
 * Turns a validated intent into the shortest valid plan of registered tools.
 *
 * 1. A deterministic template for the intent (known objectives) is preferred:
 *    it is the shortest plan we know is correct.
 * 2. Otherwise the model's proposal is used, but only if every step names a
 *    registered tool, its input passes that tool's schema, references point
 *    at declared dependencies, and the graph is acyclic.
 * 3. The optimizer removes duplicate steps and keeps a single navigation.
 *
 * Risk, permissions and confirmation come from the registry, never the model.
 */

export interface DraftStep {
  id: string
  tool: string
  input: Record<string, unknown>
  dependsOn: string[]
  reason: string
  skipIfEmpty?: string | null
}

export class PlanError extends Error {
  constructor(
    message: string,
    readonly issues: string[] = []
  ) {
    super(message)
  }
}

const RISK_ORDER: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2 }

function maxRisk(levels: RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>((worst, level) => (RISK_ORDER[level] > RISK_ORDER[worst] ? level : worst), "low")
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

const PAGE_WORDS: [RegExp, PageId][] = [
  [/\baudit\b/i, "audit"],
  [/\bhistory\b|\bruns?\b/i, "history"],
  [/\busers?\b|\bpermissions?\b|\broles?\b/i, "users"],
  [/\bsettings?\b/i, "settings"],
  [/\bworkflows?\b/i, "workflows"],
  [/\breports?\b/i, "reports"],
  [/\btickets?\b|\bsupport\b/i, "tickets"],
  [/\binventory\b|\bstock\b|\bproducts?\b/i, "inventory"],
  [/\borders?\b/i, "orders"],
  [/\bcustomers?\b/i, "customers"],
  [/\btransactions?\b|\bpayments?\b/i, "transactions"],
  [/\bstudio\b/i, "studio"],
  [/\boverview\b|\bdashboard\b|\bhome\b/i, "overview"],
]

function pageFor(intent: Intent): PageId | null {
  const search = intent.filters.search?.trim().toLowerCase()
  if (search && (PAGE_IDS as readonly string[]).includes(search)) return search as PageId
  return PAGE_WORDS.find(([pattern]) => pattern.test(`${search ?? ""} ${intent.objective}`))?.[1] ?? null
}

const DASHBOARD_RANGE: Partial<Record<string, "7d" | "30d" | "90d" | "month">> = {
  today: "7d",
  yesterday: "7d",
  last_7_days: "7d",
  last_30_days: "30d",
  last_90_days: "90d",
  this_month: "month",
}

function has(intent: Intent, operation: Intent["operation"]): boolean {
  return intent.operation === operation || intent.additionalOperations.includes(operation)
}

function statuses<T extends string>(values: string[] | null, allowed: readonly T[]): T[] {
  return (values ?? []).filter((value): value is T => (allowed as readonly string[]).includes(value))
}

const TXN_STATUSES = ["succeeded", "failed", "pending", "refunded"] as const
const ORDER_STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled", "failed"] as const
const TICKET_STATUSES = ["open", "in_progress", "waiting", "resolved", "closed", "unresolved"] as const
const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const

const TXN_METHODS = ["card", "bank_transfer", "wallet"] as const
const ORDER_CHANNELS = ["web", "mobile", "partner", "sales"] as const
const CUSTOMER_SEGMENTS = ["enterprise", "mid_market", "smb"] as const

/** A customer the resolver settled to one record id (lib/intent/clarify.ts). A name alone is never used as a filter. */
function resolvedCustomerId(intent: Intent): string | null {
  const reference = intent.entities.find((entity) => entity.type === "customer")?.reference ?? ""
  return /^cus_[a-z0-9]{3,32}$/.test(reference) ? reference : null
}

/** The shortest known plan for an intent, or null when no template applies. */
export function templatePlan(intent: Intent): DraftStep[] | null {
  const f = intent.filters
  const dateRange = f.dateRange
  const exporting = has(intent, "export")
  const customerId = resolvedCustomerId(intent)

  switch (intent.module) {
    case "transactions": {
      const status = statuses(f.status, TXN_STATUSES)
      if (intent.operation === "analyze") {
        return [
          { id: "s1", tool: "analyzeFailedTransactions", input: { dateRange }, dependsOn: [], reason: "Group failed payments by cause, method and day" },
          { id: "s2", tool: "filterTransactions", input: { status: ["failed"], dateRange }, dependsOn: [], reason: "Show the failed transactions on the Transactions page" },
        ]
      }
      const filters = { status, method: statuses(f.method, TXN_METHODS), dateRange, customerId, search: f.search }
      const steps: DraftStep[] = [
        { id: "s1", tool: "searchTransactions", input: { ...filters, limit: intent.limit ?? 200 }, dependsOn: [], reason: "Find the matching transactions" },
        { id: "s2", tool: "filterTransactions", input: filters, dependsOn: [], reason: "Apply the same filters on the Transactions page" },
      ]
      if (exporting) steps.push({ id: "s3", tool: "exportCSV", input: { resource: "transactions", params: { $ref: "s2.params" } }, dependsOn: ["s2"], reason: "Export the filtered list as CSV" })
      return steps
    }

    case "orders": {
      if (intent.operation === "update") {
        const order = intent.entities.find((entity) => entity.type === "order")?.reference
        if (!order || !intent.targetStatus) return null
        return [
          { id: "s1", tool: "updateOrderStatus", input: { order, status: intent.targetStatus, reason: intent.constraints[0] ?? null }, dependsOn: [], reason: "Change the order status after checking the allowed transition" },
          { id: "s2", tool: "navigateToPage", input: { page: "orders", params: { open: { $ref: "s1.orderId" }, selected: { $ref: "s1.orderId" } } }, dependsOn: ["s1"], reason: "Open the updated order and highlight its row" },
        ]
      }
      if (intent.operation === "analyze") {
        return [
          { id: "s1", tool: "analyzeFailedOrders", input: { dateRange }, dependsOn: [], reason: "Group failed orders by cause and explain each" },
          { id: "s2", tool: "navigateToPage", input: { page: "orders", params: { status: "failed" } }, dependsOn: [], reason: "Show the failed orders" },
        ]
      }
      const status = statuses(f.status, ORDER_STATUSES)
      const steps: DraftStep[] = [
        { id: "s1", tool: "searchOrders", input: { status, channel: statuses(f.channel, ORDER_CHANNELS), customerId, dateRange, search: f.search, limit: intent.limit ?? 200 }, dependsOn: [], reason: "Find the matching orders" },
        { id: "s2", tool: "navigateToPage", input: { page: "orders", params: { $ref: "s1.params" } }, dependsOn: ["s1"], reason: "Show them on the Orders page with the same filters" },
      ]
      if (exporting) steps.push({ id: "s3", tool: "exportCSV", input: { resource: "orders", params: { $ref: "s1.params" } }, dependsOn: ["s1"], reason: "Export the same orders as CSV" })
      return steps
    }

    case "inventory":
    case "products":
    case "tasks": {
      if (intent.operation === "compare") {
        return [
          { id: "s1", tool: "compareProducts", input: { top: Math.min(Math.max(intent.limit ?? 3, 2), 10), dateRange }, dependsOn: [], reason: "Rank products by units sold and compare revenue, margin and stock" },
          { id: "s2", tool: "navigateToPage", input: { page: "inventory", params: { selected: { $ref: "s1.products.*.id", join: "," } } }, dependsOn: ["s1"], reason: "Highlight the compared products in Inventory" },
        ]
      }
      const createTasks = has(intent, "create")
      const steps: DraftStep[] = [
        { id: "s1", tool: "checkInventory", input: { lowStockOnly: f.lowStockOnly ?? true, category: f.category }, dependsOn: [], reason: "Find products at or below their reorder point" },
      ]
      if (createTasks) {
        steps.push(
          { id: "s2", tool: "createRestockTask", input: { productIds: { $ref: "s1.needingRestock" } }, dependsOn: ["s1"], reason: "Create one restock task per product without an open one", skipIfEmpty: "productIds" },
          { id: "s3", tool: "navigateToPage", input: { page: "inventory", params: { tab: "tasks" } }, dependsOn: ["s2"], reason: "Show the new restock tasks" }
        )
      } else {
        const params: Record<string, string> = f.category ? { stock: "low,out", category: f.category } : { stock: "low,out" }
        steps.push({ id: "s2", tool: "navigateToPage", input: { page: "inventory", params }, dependsOn: [], reason: "Show low-stock products in Inventory" })
        if (exporting) steps.push({ id: "s3", tool: "exportCSV", input: { resource: "inventory", params }, dependsOn: [], reason: "Export the low-stock list as CSV" })
      }
      return steps
    }

    case "customers": {
      const unresolved = (f.status ?? []).includes("unresolved")
      if (unresolved) {
        const steps: DraftStep[] = [
          { id: "s1", tool: "getCustomerDetails", input: { unresolvedTicketsOnly: true }, dependsOn: [], reason: "Find customers with open, in-progress or waiting tickets" },
          { id: "s2", tool: "navigateToPage", input: { page: "customers", params: { tickets: "unresolved" } }, dependsOn: [], reason: "Show them on the Customers page" },
        ]
        if (exporting) steps.push({ id: "s3", tool: "exportCSV", input: { resource: "customers", params: { tickets: "unresolved" } }, dependsOn: [], reason: "Export the list as CSV" })
        return steps
      }
      const params: Record<string, string> = {}
      const customerStatus = (f.status ?? []).filter((value) => ["active", "at_risk", "churned"].includes(value))
      if (customerStatus.length) params.status = customerStatus.join(",")
      const segment = statuses(f.segment, CUSTOMER_SEGMENTS)
      if (segment.length) params.segment = segment.join(",")
      if (f.search) params.q = f.search
      const steps: DraftStep[] = [{ id: "s1", tool: "navigateToPage", input: { page: "customers", params }, dependsOn: [], reason: "Show the customers" }]
      if (exporting) steps.push({ id: "s2", tool: "exportCSV", input: { resource: "customers", params }, dependsOn: [], reason: "Export the list as CSV" })
      return steps
    }

    case "tickets": {
      if (intent.operation === "update") {
        const ticket = intent.entities.find((entity) => entity.type === "ticket")?.reference
        if (!ticket || !intent.targetStatus) return null
        return [
          { id: "s1", tool: "updateTicketStatus", input: { ticket, status: intent.targetStatus }, dependsOn: [], reason: "Change the ticket status after checking the allowed transition" },
          { id: "s2", tool: "navigateToPage", input: { page: "tickets", params: { open: { $ref: "s1.ticketId" }, selected: { $ref: "s1.ticketId" } } }, dependsOn: ["s1"], reason: "Open the updated ticket and highlight its row" },
        ]
      }
      const status = statuses(f.status, TICKET_STATUSES)
      const priority = statuses(f.priority, TICKET_PRIORITIES)
      const params: Record<string, string> = {}
      if (status.length) params.status = status.join(",")
      if (priority.length) params.priority = priority.join(",")
      if (customerId) params.customer = customerId
      const steps: DraftStep[] = [
        { id: "s1", tool: "searchSupportTickets", input: { status, priority, customerId, search: f.search, limit: intent.limit ?? 200 }, dependsOn: [], reason: "Find the matching tickets" },
        { id: "s2", tool: "navigateToPage", input: { page: "tickets", params }, dependsOn: [], reason: "Show them on the Support Tickets page" },
      ]
      if (exporting) steps.push({ id: "s3", tool: "exportCSV", input: { resource: "tickets", params }, dependsOn: [], reason: "Export the tickets as CSV" })
      return steps
    }

    case "reports": {
      const period = f.dateRange?.preset === "last_month" ? "last_month" : "this_month"
      const steps: DraftStep[] = [
        { id: "s1", tool: "generateReport", input: { type: "monthly_sales", period }, dependsOn: [], reason: "Aggregate the month's orders into a saved sales report" },
        { id: "s2", tool: "navigateToPage", input: { page: "reports", params: { report: { $ref: "s1.reportId" } } }, dependsOn: ["s1"], reason: "Open the new report" },
      ]
      // "Export it as CSV": the report itself, from the stored figures, once its totals check out.
      if (exporting) steps.push({ id: "s3", tool: "exportReportCSV", input: { reportId: { $ref: "s1.reportId" } }, dependsOn: ["s1"], reason: "Download the saved report as CSV" })
      return steps
    }

    case "dashboard": {
      const range = dateRange ? DASHBOARD_RANGE[dateRange.preset] : undefined
      if (range) return [{ id: "s1", tool: "updateDashboardFilters", input: { range }, dependsOn: [], reason: "Set the Overview date range" }]
      const page = pageFor(intent)
      if (page) return [{ id: "s1", tool: "navigateToPage", input: { page, params: {} }, dependsOn: [], reason: "Open the requested page" }]
      return null
    }
  }
  return null
}

/**
 * The risk of what an objective would do, before there is a plan (while a
 * question about the record or a detail is open, or after a denial). Taken
 * from the registry's tool metadata for the intended action, never from the
 * model's advisory riskLevel: "Cancel Ravi's order" is high risk while the
 * server is still asking which order. An update whose target status is not
 * known yet takes the highest risk any status could have.
 */
export function intendedRisk(intent: Intent): RiskLevel {
  if (intent.operation === "update" && (intent.module === "orders" || intent.module === "tickets")) {
    const tool = getTool(intent.module === "orders" ? "updateOrderStatus" : "updateTicketStatus")
    if (!tool) return "high"
    const targets = intent.targetStatus ? [intent.targetStatus] : intent.module === "orders" ? [...ORDER_STATUSES] : [...TICKET_STATUSES]
    return maxRisk(targets.map((status) => riskFor(tool, { status })))
  }
  const steps = templatePlan(intent)
  if (!steps) return "low"
  return maxRisk(steps.map((step) => {
    const tool = getTool(step.tool)
    return tool ? riskFor(tool, step.input) : "high"
  }))
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function stripRefs(input: Record<string, unknown>, refFields: Set<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([key]) => !refFields.has(key)))
}

/** Validates draft steps against the registry. Returns every problem found. */
export function validateSteps(steps: DraftStep[]): string[] {
  const issues: string[] = []
  const ids = new Set<string>()
  if (steps.length === 0) issues.push("The plan has no steps.")
  if (steps.length > 10) issues.push("The plan has more than 10 steps.")
  for (const step of steps) {
    if (!STEP_KEY.test(step.id)) issues.push(`${step.id}: invalid step id.`)
    if (ids.has(step.id)) issues.push(`${step.id}: duplicate step id.`)
    ids.add(step.id)
  }
  for (const step of steps) {
    const tool = getTool(step.tool)
    if (!tool) {
      issues.push(`${step.id}: "${step.tool}" is not a registered tool.`)
      continue
    }
    for (const dependency of step.dependsOn) {
      if (!ids.has(dependency)) issues.push(`${step.id}: depends on unknown step ${dependency}.`)
      if (dependency === step.id) issues.push(`${step.id}: depends on itself.`)
    }
    const refs = collectRefs(step.input)
    for (const { ref } of refs) {
      const parsed = parseRef(ref.$ref)
      if (!parsed) {
        issues.push(`${step.id}: malformed reference ${ref.$ref}.`)
        continue
      }
      if (!step.dependsOn.includes(parsed.step)) issues.push(`${step.id}: references ${parsed.step} without depending on it.`)
      const source = steps.find((candidate) => candidate.id === parsed.step)
      const sourceTool = source ? getTool(source.tool) : undefined
      const shape = sourceTool && "shape" in sourceTool.outputSchema ? (sourceTool.outputSchema.shape as Record<string, unknown>) : null
      if (shape && !(parsed.path[0] in shape)) issues.push(`${step.id}: ${source?.tool} has no output field "${parsed.path[0]}".`)
    }
    const refFields = new Set(refs.map((entry) => entry.field))
    const parsed = tool.inputSchema.safeParse(stripRefs(step.input, refFields))
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "")
        if (!refFields.has(field)) issues.push(`${step.id} (${step.tool}): ${issue.path.join(".") || "input"} ${issue.message}`)
      }
    }
  }
  if (issues.length === 0 && hasCycle(steps)) issues.push("The plan's dependencies form a cycle.")
  return issues
}

function hasCycle(steps: DraftStep[]): boolean {
  const state = new Map<string, "visiting" | "done">()
  const byId = new Map(steps.map((step) => [step.id, step]))
  const visit = (id: string): boolean => {
    if (state.get(id) === "done") return false
    if (state.get(id) === "visiting") return true
    state.set(id, "visiting")
    for (const dependency of byId.get(id)?.dependsOn ?? []) if (visit(dependency)) return true
    state.set(id, "done")
    return false
  }
  return steps.some((step) => visit(step.id))
}

function depthOf(steps: DraftStep[]): number {
  const byId = new Map(steps.map((step) => [step.id, step]))
  const memo = new Map<string, number>()
  const depth = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!
    const value = 1 + Math.max(0, ...(byId.get(id)?.dependsOn ?? []).map(depth))
    memo.set(id, value)
    return value
  }
  return steps.length ? Math.max(...steps.map((step) => depth(step.id))) : 0
}

/** Parses the model's proposal into draft steps; malformed JSON is reported, not repaired. */
export function draftsFromProposal(proposed: ProposedStep[]): { steps: DraftStep[]; issues: string[] } {
  const issues: string[] = []
  const steps: DraftStep[] = []
  for (const step of proposed) {
    try {
      const input = JSON.parse(step.inputJson || "{}") as unknown
      if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("not an object")
      steps.push({ id: step.id, tool: step.tool, input: input as Record<string, unknown>, dependsOn: step.dependsOn, reason: step.reason })
    } catch {
      issues.push(`${step.id}: input is not a JSON object.`)
    }
  }
  return { steps, issues }
}

// ---------------------------------------------------------------------------
// Optimization
// ---------------------------------------------------------------------------

function stableKey(step: DraftStep): string {
  return `${step.tool}:${JSON.stringify(step.input, Object.keys(step.input).sort())}`
}

/** Removes duplicate read steps and keeps only the last navigation. Rewires dependencies. */
export function optimize(steps: DraftStep[]): { steps: DraftStep[]; notes: string[] } {
  const notes: string[] = []
  const replaced = new Map<string, string>()
  const seen = new Map<string, string>()
  let kept: DraftStep[] = []
  for (const step of steps) {
    const tool = getTool(step.tool)
    const key = stableKey(step)
    if (tool && tool.kind !== "write" && seen.has(key)) {
      replaced.set(step.id, seen.get(key)!)
      notes.push(`Removed ${step.id}: it repeated ${seen.get(key)} (${step.tool}).`)
      continue
    }
    seen.set(key, step.id)
    kept.push(step)
  }
  const navigations = kept.filter((step) => step.tool === "navigateToPage" || step.tool === "filterTransactions" || step.tool === "updateDashboardFilters")
  if (navigations.length > 1) {
    const last = navigations[navigations.length - 1]
    const referenced = new Set(kept.flatMap((step) => step.dependsOn))
    for (const navigation of navigations.slice(0, -1)) {
      if (referenced.has(navigation.id)) continue
      kept = kept.filter((step) => step !== navigation)
      notes.push(`Removed ${navigation.id}: only the final navigation (${last.id}) is visible to the user.`)
    }
  }
  const rewrite = (id: string) => replaced.get(id) ?? id
  const rewriteRefs = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rewriteRefs)
    if (typeof value === "object" && value !== null) {
      const record = value as Record<string, unknown>
      if (typeof record.$ref === "string") {
        const [stepId, ...path] = record.$ref.split(".")
        return { ...record, $ref: [rewrite(stepId), ...path].join(".") }
      }
      return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, rewriteRefs(item)]))
    }
    return value
  }
  const ids = new Set(kept.map((step) => step.id))
  kept = kept.map((step) => ({
    ...step,
    input: rewriteRefs(step.input) as Record<string, unknown>,
    dependsOn: [...new Set(step.dependsOn.map(rewrite))].filter((id) => ids.has(id)),
  }))
  return { steps: kept, notes }
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

function toPlanStep(step: DraftStep, tool: AnyTool): PlanStep {
  const refFields = new Set(collectRefs(step.input).map((entry) => entry.field))
  // Defaults for display and permission purposes; refs stay in place for the engine.
  const parsed = tool.inputSchema.safeParse(stripRefs(step.input, refFields))
  const display = parsed.success ? { ...(parsed.data as Record<string, unknown>), ...Object.fromEntries(Object.entries(step.input).filter(([key]) => refFields.has(key))) } : step.input
  return {
    id: step.id,
    tool: tool.name,
    title: tool.title,
    input: display,
    dependsOn: step.dependsOn,
    reason: step.reason.slice(0, 200),
    risk: riskFor(tool, display),
    requiredPermissions: requiredPermissions(tool, display),
    requiresConfirmation: needsConfirmation(tool, display),
    expectedResult: safeExpected(tool, display).slice(0, 240),
    skipIfEmpty: step.skipIfEmpty ?? null,
  }
}

function safeExpected(tool: AnyTool, input: Record<string, unknown>): string {
  try {
    return tool.expectedResult(input)
  } catch {
    return tool.description
  }
}

export interface BuiltPlan {
  plan: Plan
  /** Issues with the model's proposal when it was discarded in favour of a template. */
  discardedProposal: string[] | null
}

export function buildPlan(intent: Intent, proposed: ProposedStep[]): BuiltPlan {
  const template = templatePlan(intent)
  let drafts: DraftStep[]
  let source: Plan["source"]
  let discardedProposal: string[] | null = null
  const optimizations: string[] = []

  if (template) {
    drafts = template
    source = "template"
    if (proposed.length) {
      const fromModel = draftsFromProposal(proposed)
      const issues = [...fromModel.issues, ...validateSteps(fromModel.steps)]
      if (issues.length) discardedProposal = issues
      else if (fromModel.steps.length !== template.length) optimizations.push(`Used the ${template.length}-step template instead of the model's ${fromModel.steps.length}-step proposal.`)
    }
  } else if (proposed.length) {
    const fromModel = draftsFromProposal(proposed)
    const issues = [...fromModel.issues, ...validateSteps(fromModel.steps)]
    if (issues.length) throw new PlanError("The proposed plan did not pass validation.", issues)
    drafts = fromModel.steps
    source = "llm"
  } else {
    throw new PlanError("No supported plan matches this objective.")
  }

  const issues = validateSteps(drafts)
  if (issues.length) throw new PlanError("The plan did not pass validation.", issues)
  const optimized = optimize(drafts)
  optimizations.push(...optimized.notes)
  const steps = optimized.steps.map((step) => toPlanStep(step, getTool(step.tool)!))
  const finalIssues = validateSteps(optimized.steps)
  if (finalIssues.length) throw new PlanError("The optimized plan did not pass validation.", finalIssues)
  const parallel = steps.filter((step) => step.dependsOn.length === 0).length
  if (parallel > 1) optimizations.push(`${parallel} independent steps run in parallel.`)

  return {
    plan: {
      steps,
      source,
      optimizations,
      riskLevel: maxRisk(steps.map((step) => step.risk)),
      requiredPermissions: [...new Set(steps.flatMap((step) => step.requiredPermissions))].sort(),
      depth: depthOf(optimized.steps),
      before: { steps: drafts.length, depth: depthOf(drafts) },
    },
    discardedProposal,
  }
}

/** Server-side permission check for a whole plan, before anything runs. */
export function missingPlanPermissions(plan: Plan, actor: Actor): { stepId: string; tool: string; missing: Permission[] }[] {
  return plan.steps
    .map((step) => ({ stepId: step.id, tool: step.tool, missing: (step.requiredPermissions as Permission[]).filter((permission) => !actor.permissions.has(permission)) }))
    .filter((entry) => entry.missing.length > 0)
}
