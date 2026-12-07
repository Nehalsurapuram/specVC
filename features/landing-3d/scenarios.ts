/**
 * Test-drive scripts for the landing page. They mirror the plans the real
 * planner builds for these objectives (same tools, same approval gate, same
 * retry behaviour), but nothing here touches the server: the landing page plays
 * them on timers, then links to the Intent Studio to run the real thing.
 */

export type Risk = "low" | "medium" | "high"

export type DriveStep = {
  tool: string
  /** Shown while the step runs. */
  detail: string
  /** Shown when the step completes. */
  done: string
  /** Steps that share a group run in parallel. */
  group: number
  /** The step stops for explicit approval with this reason. */
  approval?: string
  /** The step fails once with this transient error, then succeeds on retry. */
  retry?: string
}

export type DriveScenario = {
  id: string
  prompt: string
  module: string
  filters: string[]
  risk: Risk
  steps: DriveStep[]
  result: string
}

export const DRIVE_SCENARIOS: DriveScenario[] = [
  {
    id: "failed-transactions",
    prompt: "Find all failed transactions from the last seven days",
    module: "Transactions",
    filters: ["status = failed", "date ≥ today − 7d"],
    risk: "low",
    steps: [
      { tool: "searchTransactions", detail: "Query failed transactions in the window", done: "Rows read back and verified", group: 0 },
      { tool: "analyzeFailedTransactions", detail: "Group failures by reason and gateway", done: "Failure reasons summarised", group: 1 },
      { tool: "navigateToPage", detail: "Open Transactions with the same filters", done: "Page opened, filters applied", group: 2 },
    ],
    result: "Opens Transactions filtered to status=failed, last 7 days.",
  },
  {
    id: "restock",
    prompt: "Identify products with low inventory and create restocking tasks",
    module: "Inventory",
    filters: ["stock ≤ reorder point"],
    risk: "medium",
    steps: [
      { tool: "checkInventory", detail: "Find items at or below their reorder point", done: "Low-stock items confirmed", group: 0 },
      {
        tool: "createRestockTask",
        detail: "One restock task per low-stock product",
        done: "Tasks created and verified",
        group: 1,
        approval: "Creates purchasing work. Needs your approval.",
      },
      { tool: "navigateToPage", detail: "Open Tasks and select the new ones", done: "Page opened, tasks selected", group: 2 },
    ],
    result: "Creates the tasks after approval, then opens Inventory → Tasks with them selected.",
  },
  {
    id: "pending-orders",
    prompt: "Show pending orders and export them as CSV",
    module: "Orders",
    filters: ["status = pending"],
    risk: "low",
    steps: [
      {
        tool: "searchOrders",
        detail: "Query pending orders",
        done: "Rows read back and verified",
        group: 0,
        retry: "Injected transient failure (the Studio's demo toggle). Retrying with backoff.",
      },
      { tool: "exportCSV", detail: "Build a CSV from the result", done: "CSV ready", group: 1 },
      { tool: "navigateToPage", detail: "Open Orders with the same filter", done: "Page opened, download started", group: 2 },
    ],
    result: "Opens Orders filtered to pending and downloads the CSV.",
  },
  {
    id: "monthly-report",
    prompt: "Generate a monthly sales report",
    module: "Reports",
    filters: ["period = this month"],
    risk: "low",
    steps: [
      { tool: "searchTransactions", detail: "Settled transactions this month", done: "Transactions loaded", group: 0 },
      { tool: "searchOrders", detail: "Orders placed this month", done: "Orders loaded", group: 0 },
      { tool: "generateReport", detail: "Totals, trends and top products", done: "Report stored", group: 1 },
      { tool: "navigateToPage", detail: "Open the new report", done: "Report opened", group: 2 },
    ],
    result: "Saves the report and opens it in Reports.",
  },
]
