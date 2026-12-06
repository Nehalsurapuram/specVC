"use client"

import { ClipboardListIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ColumnMenu } from "@/kit/data-table/column-menu"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatDate, formatNumber, formatRelative } from "@/kit/data/format"
import { useKitMutation, useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { BulkActionBar } from "@/kit/ui-patterns/bulk-action-bar"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { plural } from "@/features/modules/format"
import { CountStrip, ResetButton, SelectionBanner, StatusPill } from "@/features/modules/list-parts"
import { useOpenRecord, useWorkflowSelection } from "@/features/modules/record-params"
import { RowLink } from "@/features/modules/status-change"
import { patchRecord } from "@/features/modules/types"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { optionsOf, TASK_PRIORITY, TASK_STATUS, TASK_STATUSES, TASK_TYPE, TASK_TYPES } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import { currentTime } from "@/lib/clock"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { TaskSheet } from "./task-sheet"
import { TaskStatusSelect, useTaskStatus } from "./task-parts"

const FILTERS = ["status", "type"] as const
const STRIP_TONES = { open: "muted", in_progress: "info", done: "success", cancelled: "muted" } as const

/** `type` absent means restock (this tab's purpose); `type=all` shows every task type. */
const TYPE_ITEMS: Record<string, string> = { restock: "Restock tasks", all: "All task types", ...Object.fromEntries(TASK_TYPES.filter((type) => type !== "restock").map((type) => [type, `${TASK_TYPE[type].label} tasks`])) }

type Task = Resources["tasks"]

export function TasksTab() {
  const list = useListState({ filters: FILTERS, defaultSort: "" })
  const { open, setOpen } = useOpenRecord()
  const picked = useWorkflowSelection()
  const [hidden, setHidden] = useState<string[]>([])
  const can = useCan()
  const editable = can("tasks:update")
  const setStatus = useTaskStatus()
  const bulk = useKitMutation((input: { ids: string[]; status: string }) => Promise.all(input.ids.map((id) => patchRecord("tasks", id, { status: input.status }))), {
    success: (_, input) => ({ title: `Marked ${plural(input.ids.length, "task")} ${TASK_STATUS[input.status as keyof typeof TASK_STATUS].label.toLowerCase()}` }),
    error: "Could not update the tasks",
    invalidate: ["tasks", "inventory"],
  })

  const typeChoice = list.filters.type[0] ?? "restock"
  const query = useMemo(() => {
    const filters = { ...list.query.filters, type: typeChoice === "all" ? [] : [typeChoice], ...(picked.onlySelected ? { ids: picked.workflowIds } : {}) }
    return { ...list.query, filters }
  }, [list.query, typeChoice, picked.onlySelected, picked.workflowIds])
  const rows = useList<Resources, "tasks">("tasks", query)
  const counts = useFacetCounts("tasks", query, "status", TASK_STATUSES)

  const columns = useMemo<DataColumn<Task>[]>(
    () => [
      {
        id: "title",
        header: "Task",
        hideable: false,
        cell: (row) => (
          <span className="flex min-w-0 max-w-96 flex-col">
            <span className="truncate font-medium">{row.title}</span>
            {row.description && <span className="truncate text-xs text-muted-foreground">{row.description}</span>}
          </span>
        ),
      },
      {
        id: "product",
        header: "Product",
        className: "w-40",
        cell: (row) => (row.productId ? <RowLink href={`/inventory?open=${row.productId}`} className="font-mono text-xs">{row.sku ?? row.productName}</RowLink> : <span className="text-muted-foreground">—</span>),
      },
      { id: "quantity", header: "Quantity", className: "w-24 text-end", cell: (row) => <span className="font-mono tabular-nums">{row.quantity === null ? "—" : formatNumber(row.quantity)}</span> },
      { id: "priority", header: "Priority", className: "w-28", cell: (row) => <StatusPill map={TASK_PRIORITY} value={row.priority} /> },
      {
        id: "status",
        header: "Status",
        sortId: "status",
        className: "w-36",
        cell: (row) => <TaskStatusSelect task={row} editable={editable} disabled={setStatus.isPending} onChange={(status) => setStatus.mutate({ task: row, status })} />,
      },
      {
        id: "dueAt",
        header: "Due",
        sortId: "dueAt",
        className: "w-32",
        cell: (row) => {
          if (!row.dueAt) return <span className="text-muted-foreground">—</span>
          const overdue = (row.status === "open" || row.status === "in_progress") && new Date(row.dueAt) < currentTime()
          return <span className={cn(overdue ? "font-medium text-destructive" : "text-muted-foreground")}>{overdue ? `Overdue · ${formatDate(row.dueAt, "day")}` : formatDate(row.dueAt)}</span>
        },
      },
      { id: "createdBy", header: "Created by", className: "w-36", cell: (row) => <span className="flex flex-col"><span>{row.createdByName}</span>{row.workflowId && <span className="text-xs text-muted-foreground">via workflow</span>}</span> },
      { id: "createdAt", header: "Created", sortId: "createdAt", sortDescFirst: true, className: "w-32", cell: (row) => <span className="text-muted-foreground">{formatRelative(row.createdAt)}</span> },
    ],
    // The mutation object is stable; rebuild only when permissions change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editable, setStatus.isPending]
  )

  const filtered = list.activeFilterCount > 0

  return (
    <>
      <SelectionBanner
        count={picked.workflowIds.length}
        onlySelected={picked.onlySelected}
        onToggleOnly={() => {
          list.setPage(1)
          picked.setOnlySelected(!picked.onlySelected)
        }}
        onDismiss={picked.dismiss}
      />

      <CountStrip
        total={rows.data?.total}
        noun={typeChoice === "restock" ? "restock tasks" : "tasks"}
        loading={rows.isFetching}
        segments={TASK_STATUSES.map((status) => ({ value: status, label: TASK_STATUS[status].label, count: counts[status], active: list.filters.status.includes(status), tone: STRIP_TONES[status] }))}
        onSegment={(status) => list.setFilter("status", list.filters.status.length === 1 && list.filters.status[0] === status ? [] : [status])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select items={TYPE_ITEMS} value={typeChoice} onValueChange={(value) => value && list.setFilter("type", value === "restock" ? [] : [value])}>
          <SelectTrigger size="sm" aria-label="Task type" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {Object.entries(TYPE_ITEMS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(TASK_STATUSES, TASK_STATUS)} />
        {filtered && <ResetButton onClick={list.clearFilters} />}
        <div className="ms-auto hidden md:block">
          <ColumnMenu columns={columns} hidden={hidden} onHiddenChange={setHidden} />
        </div>
      </div>

      {rows.isError ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            label="Tasks"
            columns={columns}
            rows={rows.data?.rows}
            getRowId={(row) => row.id}
            loading={rows.isPending}
            sort={list.sort}
            onSortChange={list.setSort}
            selection={picked.selection}
            onSelectionChange={picked.setSelection}
            hiddenColumns={hidden}
            onHiddenColumnsChange={setHidden}
            onRowClick={(row) => setOpen(row.id)}
            empty={
              <EmptyState
                icon={ClipboardListIcon}
                className="border bg-card"
                title={filtered ? "No tasks match" : "No restock tasks yet"}
                description={filtered ? "Clear the filters to see every task." : "Select low-stock products on the Stock levels tab and choose Create restock tasks, or ask a workflow to restock them."}
              />
            }
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} selectedCount={picked.selection.length} />
          )}
        </div>
      )}

      <BulkActionBar count={picked.selection.length} onClear={() => picked.setSelection([])}>
        {editable ? (
          (["in_progress", "done", "cancelled"] as const).map((status) => (
            <Button key={status} variant="outline" size="sm" disabled={bulk.isPending} onClick={() => bulk.mutate({ ids: picked.selection, status }, { onSuccess: () => picked.setSelection([]) })}>
              Mark {TASK_STATUS[status].label.toLowerCase()}
            </Button>
          ))
        ) : (
          <span className="px-2 text-sm text-muted-foreground">Your role cannot change tasks.</span>
        )}
      </BulkActionBar>

      <TaskSheet id={open && open.startsWith("tsk_") ? open : null} onClose={() => setOpen(null)} />
    </>
  )
}
