import { z } from "zod"

/**
 * Typed application actions: the only way a workflow changes what the user
 * sees. Tools emit them on the server, the engine streams them, and the
 * client dispatcher (features/intent/app-action-dispatcher.tsx) applies them
 * after validating them again with these schemas. Anything else is dropped.
 *
 * Pages and their URL parameters are registered here. List pages read their
 * filters from the URL (kit/data/url-state.ts), so navigating to a page with
 * parameters is how a workflow applies filters to the real screen.
 */

export const PAGES = {
  overview: { path: "/overview", title: "Overview", params: ["range"] },
  studio: { path: "/studio", title: "Intent Studio", params: ["prompt", "run"] },
  workflows: { path: "/workflows", title: "Workflows", params: ["tab"] },
  impact: { path: "/impact", title: "Impact", params: [] },
  transactions: { path: "/transactions", title: "Transactions", params: ["q", "status", "method", "type", "customer", "from", "to", "sort", "page", "size", "open", "selected"] },
  customers: { path: "/customers", title: "Customers", params: ["q", "segment", "status", "tickets", "sort", "page", "size", "open", "selected"] },
  orders: { path: "/orders", title: "Orders", params: ["q", "status", "channel", "customer", "from", "to", "sort", "page", "size", "open", "selected"] },
  inventory: { path: "/inventory", title: "Inventory", params: ["q", "category", "stock", "tab", "sort", "page", "size", "open", "selected"] },
  tickets: { path: "/tickets", title: "Support Tickets", params: ["q", "status", "priority", "customer", "from", "to", "sort", "page", "size", "open", "selected"] },
  reports: { path: "/reports", title: "Reports", params: ["report"] },
  history: { path: "/history", title: "Execution History", params: ["q", "status", "from", "to", "run", "page"] },
  audit: { path: "/audit", title: "Audit Logs", params: ["q", "status", "action", "user", "workflow", "source", "from", "to", "page"] },
  users: { path: "/users", title: "Users & Permissions", params: ["q", "role", "status", "tab"] },
  settings: { path: "/settings", title: "Settings", params: [] },
} as const satisfies Record<string, { path: string; title: string; params: readonly string[] }>

export type PageId = keyof typeof PAGES
export const PAGE_IDS = Object.keys(PAGES) as [PageId, ...PageId[]]

/** Resources whose rows a workflow may select or open on their list page. */
export const RECORD_RESOURCES = ["transactions", "customers", "orders", "products", "tickets", "tasks", "reports"] as const
export type RecordResource = (typeof RECORD_RESOURCES)[number]

/** The page each record resource lives on. */
export const RESOURCE_PAGE: Record<RecordResource, PageId> = {
  transactions: "transactions",
  customers: "customers",
  orders: "orders",
  products: "inventory",
  tickets: "tickets",
  tasks: "inventory",
  reports: "reports",
}

/** Query keys the client refreshes after a workflow changes data. */
export const DATA_RESOURCES = [...RECORD_RESOURCES, "inventory", "workflows", "audit", "users", "metrics"] as const

const paramValue = z
  .string()
  .max(600)
  .regex(/^[\p{L}\p{N} _.,:@'&+-]*$/u, "Unsupported characters in a page parameter")
const recordId = z.string().regex(/^[a-z]{2,5}_[a-z0-9]{3,32}$/, "Not a record id")

export const NavigateActionSchema = z
  .object({
    type: z.literal("navigate"),
    page: z.enum(PAGE_IDS),
    params: z.record(z.string(), paramValue),
  })
  .superRefine((action, ctx) => {
    const allowed: readonly string[] = PAGES[action.page].params
    for (const key of Object.keys(action.params)) {
      if (!allowed.includes(key)) {
        ctx.addIssue({ code: "custom", path: ["params", key], message: `"${key}" is not a parameter of ${PAGES[action.page].title}` })
      }
    }
  })

export const AppActionSchema = z.union([
  NavigateActionSchema,
  z.object({ type: z.literal("select"), resource: z.enum(RECORD_RESOURCES), ids: z.array(recordId).max(200) }),
  z.object({ type: z.literal("open"), resource: z.enum(RECORD_RESOURCES), id: recordId }),
  z.object({ type: z.literal("refresh"), resources: z.array(z.enum(DATA_RESOURCES)).min(1).max(DATA_RESOURCES.length) }),
  z.object({
    type: z.literal("download"),
    url: z.string().regex(/^\/api\/export\/[a-z]+(\?[A-Za-z0-9_.,:%=&-]*)?$/, "Downloads must come from the export endpoint"),
    filename: z.string().regex(/^[A-Za-z0-9_.-]{1,80}\.csv$/),
  }),
  z.object({
    type: z.literal("dashboard"),
    range: z.enum(["7d", "30d", "90d", "month"]),
  }),
])

export type AppAction = z.infer<typeof AppActionSchema>
export type NavigateAction = z.infer<typeof NavigateActionSchema>

/** Builds the URL of a navigate action, dropping empty parameters. */
export function hrefFor(action: Pick<NavigateAction, "page" | "params">): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(action.params)) {
    if (value !== "") search.set(key, value)
  }
  const query = search.toString()
  return `${PAGES[action.page].path}${query ? `?${query}` : ""}`
}

/** Validates actions; returns the valid ones and the reasons the others were dropped. */
export function validateActions(actions: unknown[]): { valid: AppAction[]; rejected: string[] } {
  const valid: AppAction[] = []
  const rejected: string[] = []
  for (const candidate of actions) {
    const parsed = AppActionSchema.safeParse(candidate)
    if (parsed.success) valid.push(parsed.data)
    else rejected.push(parsed.error.issues.map((issue) => issue.message).join("; "))
  }
  return { valid, rejected }
}

/** What one record is called on each page, for "2 orders highlighted". */
const RECORD_NOUN: Partial<Record<PageId, [string, string]>> = {
  transactions: ["transaction", "transactions"],
  customers: ["customer", "customers"],
  orders: ["order", "orders"],
  inventory: ["item", "items"],
  tickets: ["ticket", "tickets"],
}

const PARAM_LABEL: Record<string, string> = { q: "search", stock: "stock", category: "category", channel: "channel", method: "method", type: "type", segment: "segment", priority: "priority", role: "role", source: "source", action: "action", user: "user" }

/**
 * A readable description of a navigation, e.g. `Orders (status: pending; 1 order highlighted)`.
 * Describes what the parameters do, not their keys: "with open, selected" told the user nothing.
 */
export function describeNavigation(action: Pick<NavigateAction, "page" | "params">): string {
  const params = action.params
  const [one, many] = RECORD_NOUN[action.page] ?? ["record", "records"]
  const count = (value: string | undefined) => (value ? value.split(",").filter(Boolean) : [])
  const parts: string[] = []
  for (const [key, raw] of Object.entries(params)) {
    if (!raw) continue
    const value = raw.replaceAll("_", " ").replaceAll(",", ", ")
    if (key === "status") parts.push(`status: ${value}`)
    else if (key === "customer") parts.push("one customer's records")
    else if (key === "report") parts.push("the new report selected")
    else if (key === "tab") parts.push(`${value} tab`)
    else if (key === "range") parts.push(`range: ${value}`)
    else if (key === "workflow") parts.push("this run's entries")
    else if (key === "run") parts.push("the run opened")
    else if (key === "q") parts.push(`search: “${raw}”`)
    else if (PARAM_LABEL[key]) parts.push(`${PARAM_LABEL[key]}: ${value}`)
  }
  if (params.from || params.to) parts.push(params.from && params.to ? `from ${params.from} to ${params.to}` : params.from ? `from ${params.from}` : `until ${params.to}`)
  const selected = count(params.selected)
  const opened = count(params.open)
  if (selected.length) {
    const openedToo = opened.length === 1 && selected.includes(opened[0]!)
    parts.push(`${selected.length} ${selected.length === 1 ? one : many} highlighted${openedToo ? " and opened" : ""}`)
    if (opened.length && !openedToo) parts.push(`1 ${one} opened`)
  } else if (opened.length) parts.push(`1 ${one} opened`)
  return `${PAGES[action.page].title}${parts.length ? ` (${parts.join("; ")})` : ""}`
}
