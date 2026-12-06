"use client"

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useKitMutation } from "@/kit/data/hooks"
import { StatusPill } from "@/features/modules/list-parts"
import { patchRecord } from "@/features/modules/types"
import { metaOf, TASK_STATUS, TASK_STATUSES } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

type Task = Resources["tasks"]

const ITEMS = Object.fromEntries(TASK_STATUSES.map((status) => [status, TASK_STATUS[status].label]))

export function useTaskStatus() {
  return useKitMutation((input: { task: Task; status: string }) => patchRecord<Task | null>("tasks", input.task.id, { status: input.status }), {
    success: (_, input) => ({ title: `Task marked ${metaOf(TASK_STATUS, input.status).label.toLowerCase()}`, description: input.task.title }),
    error: "Could not update the task",
    invalidate: ["tasks", "inventory"],
  })
}

/** The task's status, editable in place for roles with tasks:update. Stops clicks reaching the row. */
export function TaskStatusSelect({ task, editable, onChange, disabled }: { task: Task; editable: boolean; onChange: (status: string) => void; disabled?: boolean }) {
  if (!editable) return <StatusPill map={TASK_STATUS} value={task.status} />
  return (
    <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Select items={ITEMS} value={task.status} disabled={disabled} onValueChange={(value) => value && value !== task.status && onChange(value)}>
        <SelectTrigger size="sm" aria-label={`Status of ${task.title}`} className="h-7 w-32 border-transparent bg-transparent shadow-none hover:border-input">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {TASK_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {TASK_STATUS[status].label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  )
}
