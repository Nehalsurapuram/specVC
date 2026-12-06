/**
 * Manual baselines: how many UI actions each supported objective takes when a
 * person does it by hand in this app, without WebIntentOS.
 *
 * These are ESTIMATES, written by walking the existing screens and counting
 * every page visit, click, filter choice and typed value on the shortest
 * manual path. They are not measured from users. Reading results off the
 * screen is not counted, and neither is the time a person spends deciding,
 * so the real manual effort is at least this. The count shown in the UI is
 * always `manual.length`: change the path and the number follows.
 */

export type ManualActionKind = "visit" | "click" | "filter" | "input"

export interface ManualAction {
  kind: ManualActionKind
  label: string
}

/** A record the example command needs; filled from the database when the page renders. */
export type ExampleRecord = "pendingOrder" | "unresolvedTicket"

export interface ObjectiveBaseline {
  id: string
  title: string
  /**
   * The example objective. `{order}` and `{ticket}` are replaced with a real
   * order or ticket number, so "Run in Studio" acts on a record that exists.
   */
  example: string
  needs?: ExampleRecord
  /**
   * SQL ILIKE patterns on workflows.objective that identify past runs of this
   * objective. Omitted: the objective the rule interpreter gives the example.
   */
  objectivePatterns?: string[]
  manual: ManualAction[]
  /** Anything the count leaves out. */
  caveat?: string
}

const visit = (label: string): ManualAction => ({ kind: "visit", label })
const click = (label: string): ManualAction => ({ kind: "click", label })
const filter = (label: string): ManualAction => ({ kind: "filter", label })
const input = (label: string): ManualAction => ({ kind: "input", label })

export const BASELINE_METHOD =
  "Estimated by walking the shortest manual path through the existing screens and counting each page visit, click, filter choice and typed value. Reading the results is not counted. Not measured from users."

export const OBJECTIVE_BASELINES: ObjectiveBaseline[] = [
  {
    id: "failed-transactions",
    title: "Failed transactions, last 7 days",
    example: "Find all failed transactions from the last seven days.",
    manual: [visit("Open Transactions"), click("Open the Status filter"), filter("Choose Failed"), click("Open the From date picker"), input("Pick the date 7 days ago"), click("Open the To date picker"), input("Pick today")],
  },
  {
    id: "compare-top-products",
    title: "Compare best sellers",
    example: "Compare the three highest-selling products.",
    manual: [
      visit("Open Inventory"),
      click("Sort by Sold (30 days)"),
      click("Open product #1"),
      click("Close it"),
      click("Open product #2"),
      click("Close it"),
      click("Open product #3"),
      click("Close it"),
    ],
    caveat: "Revenue and margin still have to be compared by hand; Inventory sorts by units sold over a fixed 30 days.",
  },
  {
    id: "restock-low-inventory",
    title: "Low inventory → restock tasks",
    example: "Identify products with low inventory and create restocking tasks.",
    manual: [
      visit("Open Inventory"),
      click("Open the Stock filter"),
      filter("Choose Low"),
      filter("Choose Out of stock"),
      click("Select all rows"),
      click("Create restock tasks"),
      click("Confirm in the dialog"),
    ],
    caveat: "Products that already have an open restock task must be unselected by hand; the workflow skips them automatically.",
  },
  {
    id: "customers-unresolved-tickets",
    title: "Customers with unresolved tickets",
    example: "Find customers with unresolved support tickets.",
    manual: [visit("Open Customers"), click("Turn on the Unresolved tickets switch")],
  },
  {
    id: "monthly-sales-report",
    title: "Monthly sales report",
    example: "Generate a monthly sales report.",
    manual: [visit("Open Reports"), click("Open the Generate report menu"), click("Choose This month (to date)")],
  },
  {
    id: "investigate-failed-orders",
    title: "Investigate failed orders",
    example: "Investigate failed orders and explain their causes.",
    manual: [visit("Open Orders"), click("Open the Status filter"), filter("Choose Failed"), click("Open each failed order to read its failure reason (counted once)"), click("Close it")],
    caveat: "Counted for one order; each further failed order adds two clicks, and grouping causes is done by hand.",
  },
  {
    id: "pending-orders-csv",
    title: "Pending orders → CSV",
    example: "Show pending orders and export them as CSV.",
    manual: [visit("Open Orders"), click("Open the Status filter"), filter("Choose Pending"), click("Export")],
  },
  {
    id: "order-status-change",
    title: "Change an order's status",
    example: "Cancel order {order}",
    needs: "pendingOrder",
    objectivePatterns: ["Change order % to %"],
    manual: [visit("Open Orders"), input("Search for the order number"), click("Open the order"), click("Open the status menu"), click("Choose the new status"), click("Apply"), click("Confirm in the dialog")],
  },
  {
    id: "ticket-status-change",
    title: "Change a ticket's status",
    example: "Close ticket {ticket}",
    needs: "unresolvedTicket",
    objectivePatterns: ["Change ticket % to %"],
    manual: [visit("Open Support Tickets"), input("Search for the ticket number"), click("Open the ticket"), click("Open the status menu"), click("Choose the new status"), click("Apply"), click("Confirm in the dialog")],
  },
  {
    id: "navigate",
    title: "Open a page",
    example: "Open the audit logs",
    objectivePatterns: ["Open %"],
    manual: [click("Click the page in the sidebar")],
  },
  {
    id: "dashboard-range",
    title: "Set the dashboard range",
    example: "Show the dashboard for the last 90 days",
    objectivePatterns: ["Show the overview for %"],
    manual: [visit("Open Overview"), click("Choose 90 days in the range control")],
  },
]

export function manualActionCount(baseline: ObjectiveBaseline): number {
  return baseline.manual.length
}

/** The example with its record placeholder filled, or null when no such record exists. */
export function exampleCommand(baseline: ObjectiveBaseline, records: Partial<Record<ExampleRecord, string | null>>): string | null {
  if (!baseline.needs) return baseline.example
  const value = records[baseline.needs]
  if (!value) return null
  return baseline.example.replace("{order}", value).replace("{ticket}", value)
}
