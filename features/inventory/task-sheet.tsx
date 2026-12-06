"use client"

import Link from "next/link"

import { formatNumber, formatRelative } from "@/kit/data/format"
import { useRecord } from "@/kit/data/hooks"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { metaOf, TASK_PRIORITY, TASK_STATUS, TASK_TYPE } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"

import { TaskStatusSelect, useTaskStatus } from "./task-parts"

export function TaskSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useRecord<Resources, "tasks">("tasks", id)
  const task = record.data
  const can = useCan()
  const setStatus = useTaskStatus()

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={task ? task.title : "Task"}
      meta={task && <StatusPill map={TASK_PRIORITY} value={task.priority} />}
      description={task ? `${metaOf(TASK_TYPE, task.type).label} task created ${formatRelative(task.createdAt)} by ${task.createdByName}` : "Task details and status."}
    >
      {record.isError ? (
        <SheetError error={record.error} onRetry={() => record.refetch()} />
      ) : !task ? (
        <SheetLoading />
      ) : (
        <>
          <DetailSection title="Status">
            <div className="flex items-center gap-3">
              <TaskStatusSelect task={task} editable={can("tasks:update")} disabled={setStatus.isPending} onChange={(status) => setStatus.mutate({ task, status })} />
              {!can("tasks:update") && <span className="text-sm text-muted-foreground">Your role can view tasks but not change them.</span>}
            </div>
          </DetailSection>
          {task.description && (
            <DetailSection title="Description">
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">{task.description}</p>
            </DetailSection>
          )}
          <DetailSection title="Details">
            <DetailList
              items={[
                { label: "Type", value: metaOf(TASK_TYPE, task.type).label },
                { label: "Status", value: metaOf(TASK_STATUS, task.status).label },
                { label: "Priority", value: metaOf(TASK_PRIORITY, task.priority).label },
                {
                  label: "Product",
                  value: task.productId ? (
                    <Link href={`/inventory?open=${task.productId}`} className="underline-offset-4 hover:underline">
                      {task.productName} <span className="font-mono text-xs text-muted-foreground">{task.sku}</span>
                    </Link>
                  ) : null,
                },
                { label: "Quantity", value: task.quantity === null ? null : formatNumber(task.quantity), mono: true },
                { label: "Due", value: task.dueAt ? dateTime(task.dueAt) : null },
                { label: "Created by", value: task.createdByName },
                {
                  label: "Workflow",
                  value: task.workflowId ? (
                    <Link href={`/history?run=${task.workflowId}`} className="font-mono text-xs underline-offset-4 hover:underline">
                      {task.workflowId}
                    </Link>
                  ) : null,
                },
                { label: "Created", value: dateTime(task.createdAt) },
                { label: "Updated", value: dateTime(task.updatedAt) },
              ]}
            />
          </DetailSection>
        </>
      )}
    </RecordSheet>
  )
}
