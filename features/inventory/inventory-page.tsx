"use client"

import { parseAsArrayOf, parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs"

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { ExportButton, NavRemount } from "@/features/modules/list-parts"

import { StockTab } from "./stock-tab"
import { TasksTab } from "./tasks-tab"

const TABS = ["stock", "tasks"] as const
type Tab = (typeof TABS)[number]

const list = parseAsArrayOf(parseAsString)

/** Everything either tab keeps in the address; switching tabs clears it so one tab's filters never leak into the other. */
const PARAMS = {
  tab: parseAsStringLiteral(TABS),
  open: parseAsString,
  selected: list,
  q: parseAsString,
  sort: parseAsString,
  page: parseAsInteger,
  size: parseAsInteger,
  category: list,
  stock: list,
  status: list,
  type: list,
}

export function InventoryPage() {
  const [params, setParams] = useQueryStates(PARAMS)
  // A task id opened or selected by a workflow (RESOURCE_PAGE maps tasks here) lands on the tasks tab.
  const taskRecord = params.open?.startsWith("tsk_") || params.selected?.[0]?.startsWith("tsk_")
  const tab: Tab = params.tab ?? (taskRecord ? "tasks" : "stock")

  const switchTab = (next: Tab) => {
    if (next === tab) return
    void setParams({ tab: next === "stock" ? null : next, open: null, selected: null, q: null, sort: null, page: null, size: null, category: null, stock: null, status: null, type: null })
  }

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Stock levels against reorder points, and the restocking work that follows."
        actions={tab === "stock" ? <ExportButton resource="inventory" /> : undefined}
      />
      <Tabs value={tab} onValueChange={(value) => switchTab(value as Tab)}>
        <TabsList variant="line" className="h-9 gap-4 p-0">
          <TabsTrigger value="stock" className="flex-none px-0">
            Stock levels
          </TabsTrigger>
          <TabsTrigger value="tasks" className="flex-none px-0">
            Restock tasks
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <NavRemount>{tab === "stock" ? <StockTab key="stock" onShowTasks={() => switchTab("tasks")} /> : <TasksTab key="tasks" />}</NavRemount>
    </>
  )
}
