import { getCustomerDetails, searchSupportTickets, updateTicketStatus } from "./customers"
import { checkInventory, compareProducts, createRestockTask } from "./inventory"
import { analyzeFailedOrders, searchOrders, updateOrderStatus } from "./orders"
import { lookupCustomers, readRecords } from "./records"
import { exportCSV, exportReportCSV, generateReport } from "./reports"
import { analyzeFailedTransactions, filterTransactions, searchTransactions } from "./transactions"
import type { AnyTool } from "./types"
import { navigateToPage, updateDashboardFilters } from "./ui"

/**
 * The only operations a workflow can perform. The planner and the model may
 * name these tools and fill in their validated inputs; nothing else runs.
 */
const TOOLS: AnyTool[] = [
  searchTransactions,
  filterTransactions,
  analyzeFailedTransactions,
  getCustomerDetails,
  searchOrders,
  analyzeFailedOrders,
  updateOrderStatus,
  checkInventory,
  compareProducts,
  createRestockTask,
  searchSupportTickets,
  updateTicketStatus,
  generateReport,
  exportCSV,
  exportReportCSV,
  navigateToPage,
  updateDashboardFilters,
  readRecords,
  lookupCustomers,
]

export const TOOL_REGISTRY: ReadonlyMap<string, AnyTool> = new Map(TOOLS.map((tool) => [tool.name, tool]))
export const TOOL_NAMES = TOOLS.map((tool) => tool.name) as [string, ...string[]]

export function getTool(name: string): AnyTool | undefined {
  return TOOL_REGISTRY.get(name)
}

export function listTools(): AnyTool[] {
  return TOOLS
}
