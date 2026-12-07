import { z } from "zod"

import { NavigateActionSchema, PAGE_IDS, PAGES, type PageId } from "@/lib/app-actions/schema"
import type { Permission } from "@/lib/auth/permissions"
import { NO_RETRY } from "@/lib/workflow/errors"

import { defineTool } from "./types"

/** The permission each page needs; the same map hides sidebar links (config/nav.ts). */
export const PAGE_PERMISSIONS: Record<PageId, Permission | null> = {
  overview: "dashboard:read",
  studio: "workflows:execute",
  workflows: "workflows:execute",
  impact: "dashboard:read",
  transactions: "transactions:read",
  customers: "customers:read",
  orders: "orders:read",
  inventory: "inventory:read",
  tickets: "tickets:read",
  reports: "reports:read",
  history: "workflows:execute",
  audit: "audit:read",
  users: "users:read",
  settings: null,
}

const paramValue = z.string().max(600).regex(/^[\p{L}\p{N} _.,:@'&+-]*$/u)

export const navigateToPage = defineTool({
  name: "navigateToPage",
  title: "Open a page",
  description: `Navigates the user to a registered page with optional URL parameters (filters, search, selection). Pages: ${PAGE_IDS.map((page) => `${page} [${PAGES[page].params.join(", ")}]`).join("; ")}.`,
  module: "navigation",
  inputSchema: z.object({ page: z.enum(PAGE_IDS), params: z.record(z.string().regex(/^[a-zA-Z]{1,20}$/), paramValue).default({}) }),
  outputSchema: z.object({ page: z.string(), href: z.string() }),
  permissions: [],
  inputPermissions: (input) => {
    const permission = PAGE_PERMISSIONS[input.page as PageId]
    return permission ? [permission] : []
  },
  risk: "low",
  kind: "ui",
  requiresConfirmation: false,
  retry: NO_RETRY,
  timeoutMs: 2_000,
  expectedResult: (input) => `The ${PAGES[input.page as PageId].title} page is open`,
  async preconditions(input) {
    const parsed = NavigateActionSchema.safeParse({ type: "navigate", page: input.page, params: input.params })
    return parsed.success ? { ok: true } : { ok: false, kind: "precondition_failed", reason: parsed.error.issues.map((issue) => issue.message).join("; ") }
  },
  async execute(input) {
    const action = NavigateActionSchema.parse({ type: "navigate", page: input.page, params: input.params })
    const search = new URLSearchParams(action.params).toString()
    const href = `${PAGES[action.page].path}${search ? `?${search}` : ""}`
    const filters = Object.keys(action.params).filter((key) => !["page", "size", "sort"].includes(key))
    return {
      output: { page: action.page, href },
      effects: { summary: `Opened ${PAGES[action.page].title}${filters.length ? ` with ${filters.join(", ")}` : ""}.`, actions: [action] },
    }
  },
})

export const updateDashboardFilters = defineTool({
  name: "updateDashboardFilters",
  title: "Update dashboard filters",
  description: "Sets the Overview dashboard's date range (7d, 30d, 90d or month) and opens it.",
  module: "dashboard",
  inputSchema: z.object({ range: z.enum(["7d", "30d", "90d", "month"]) }),
  outputSchema: z.object({ range: z.string() }),
  permissions: ["dashboard:read"],
  risk: "low",
  kind: "ui",
  requiresConfirmation: false,
  retry: NO_RETRY,
  timeoutMs: 2_000,
  expectedResult: (input) => `The Overview shows the ${input.range} range`,
  async execute(input) {
    return {
      output: { range: input.range },
      effects: { summary: `Set the Overview range to ${input.range}.`, actions: [{ type: "dashboard", range: input.range }, { type: "navigate", page: "overview", params: { range: input.range } }] },
    }
  },
})
