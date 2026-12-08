/**
 * The manual equivalent of a plan, for the efficiency badge: how many clicks,
 * across how many pages, the same steps take by hand in this app.
 *
 * A STATIC ESTIMATE per tool, written by walking the shortest manual path on
 * the existing screens (the same method as lib/metrics/baselines.ts). It is
 * not measured from users. Each distinct page adds one click to open it;
 * reading the results is not counted. Client-safe: no database imports.
 */

export interface ManualCost {
  /** Clicks, choices and typed values on the page, excluding opening it. */
  clicks: number
  /** The page the step happens on, or null when it needs none of its own. */
  page: string | null
  /** What the clicks are, for the tooltip. */
  path: string
}

export const TOOL_MANUAL_COST: Record<string, ManualCost> = {
  searchTransactions: { clicks: 6, page: "transactions", path: "status filter (2), from date (2), to date (2)" },
  filterTransactions: { clicks: 0, page: "transactions", path: "the same filters, already set by hand" },
  analyzeFailedTransactions: { clicks: 6, page: "transactions", path: "status filter (2), sort by code (1), open three rows (3)" },
  getCustomerDetails: { clicks: 2, page: "customers", path: "tickets filter (2)" },
  lookupCustomers: { clicks: 3, page: "customers", path: "search the name (1), open each match (2)" },
  searchOrders: { clicks: 3, page: "orders", path: "status filter (2), search (1)" },
  analyzeFailedOrders: { clicks: 6, page: "orders", path: "status filter (2), open three orders (3), compare reasons (1)" },
  updateOrderStatus: { clicks: 6, page: "orders", path: "search (1), open the order (1), status menu (1), choose (1), confirm (1), reopen to check (1)" },
  checkInventory: { clicks: 2, page: "inventory", path: "stock filter (2)" },
  compareProducts: { clicks: 7, page: "inventory", path: "sort by sold (1), open and close three products (6)" },
  createRestockTask: { clicks: 5, page: "inventory", path: "open a product (1), restock (1), quantity (1), confirm (1), tasks tab to check (1)" },
  searchSupportTickets: { clicks: 3, page: "tickets", path: "status filter (2), priority (1)" },
  updateTicketStatus: { clicks: 6, page: "tickets", path: "search (1), open the ticket (1), status menu (1), choose (1), confirm (1), reopen to check (1)" },
  generateReport: { clicks: 4, page: "reports", path: "new report (1), type (1), period (1), generate (1)" },
  exportCSV: { clicks: 2, page: null, path: "export (1), save the file (1)" },
  exportReportCSV: { clicks: 2, page: "reports", path: "download CSV (1), save the file (1)" },
  navigateToPage: { clicks: 0, page: null, path: "counted as the page visit" },
  updateDashboardFilters: { clicks: 1, page: "overview", path: "range picker (1)" },
  readRecords: { clicks: 2, page: null, path: "refresh and reopen the record (2)" },
}

export interface Efficiency {
  manualClicks: number
  manualPages: number
  steps: number
  /** "Manual: 9 clicks across 3 pages → WebIntentOS: 1 intent, 3 steps" */
  label: string
  /** Tools without an entry in the map, left out of the count. */
  unknown: string[]
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

/** The badge for a plan: its steps' manual cost, plus one click to open each distinct page. */
export function efficiencyFor(steps: { tool: string; input?: unknown }[]): Efficiency {
  const pages = new Set<string>()
  let clicks = 0
  const unknown: string[] = []
  for (const step of steps) {
    const cost = TOOL_MANUAL_COST[step.tool]
    if (!cost) {
      unknown.push(step.tool)
      continue
    }
    clicks += cost.clicks
    // A navigation opens the page it names; it costs the visit, nothing more.
    const page = cost.page ?? (step.tool === "navigateToPage" ? ((step.input as { page?: string } | undefined)?.page ?? null) : null)
    if (page) pages.add(page)
  }
  const manualClicks = clicks + pages.size
  return {
    manualClicks,
    manualPages: pages.size,
    steps: steps.length,
    label: `Manual: ${plural(manualClicks, "click")} across ${plural(pages.size, "page")} → WebIntentOS: 1 intent, ${plural(steps.length, "step")}`,
    unknown,
  }
}
