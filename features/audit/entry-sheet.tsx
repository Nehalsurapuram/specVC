"use client"

import { ArrowUpRightIcon, LockIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { formatNumber } from "@/kit/data/format"
import { formatDuration, prettyJson } from "@/features/history/format"
import { CONFIRMATION_STATUS, PERMISSION_DECISION } from "@/features/history/vocab"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, RecordSheet } from "@/features/modules/record-sheet"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { AUDIT_SOURCE, AUDIT_STATUS } from "./vocab"

export type AuditEntry = Resources["audit"]

/**
 * One audit entry, shown from the row the list already loaded: entries are
 * append-only, so the row is the whole record and cannot have changed.
 */
export function AuditEntrySheet({ entry, onClose }: { entry: AuditEntry | null; onClose: () => void }) {
  return (
    <RecordSheet
      open={entry !== null}
      onClose={onClose}
      title={entry ? entry.action : "Audit entry"}
      meta={entry && <StatusPill map={AUDIT_STATUS} value={entry.status} />}
      description={entry ? `#${String(entry.id)} · ${dateTime(entry.createdAt)}` : undefined}
      footer={
        entry?.workflowId && (
          <>
            <Button variant="outline" render={<Link href={`/history?run=${encodeURIComponent(entry.workflowId)}`} />} nativeButton={false}>
              Open run
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            <Button variant="outline" render={<Link href={`/audit?workflow=${encodeURIComponent(entry.workflowId)}`} />} nativeButton={false}>
              All entries for this run
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
          </>
        )
      }
    >
      {entry && (
        <>
          <p className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <LockIcon className="size-3.5 shrink-0" aria-hidden />
            This entry is read-only. Audit entries cannot be edited or deleted; a database trigger rejects any change.
          </p>

          <DetailSection title="Entry">
            <DetailList
              items={[
                { label: "Time", value: dateTime(entry.createdAt) },
                { label: "User", value: entry.userName ? `${entry.userName}${entry.userRole ? ` (${entry.userRole})` : ""}` : entry.userId },
                { label: "Source", value: <StatusPill map={AUDIT_SOURCE} value={entry.source} /> },
                { label: "Action", value: entry.action, mono: true },
                { label: "Tool", value: entry.tool, mono: true },
                { label: "Permission", value: <StatusPill map={PERMISSION_DECISION} value={entry.permissionDecision} /> },
                { label: "Confirmation", value: <StatusPill map={CONFIRMATION_STATUS} value={entry.confirmationStatus} /> },
                { label: "Recovery attempts", value: formatNumber(entry.recoveryAttempts), mono: true },
                { label: "Duration", value: formatDuration(entry.durationMs), mono: true },
                {
                  label: "Workflow",
                  value: entry.workflowId ? (
                    <Link href={`/history?run=${encodeURIComponent(entry.workflowId)}`} className="font-mono underline-offset-4 hover:underline">
                      {entry.workflowId}
                    </Link>
                  ) : null,
                },
                { label: "Step", value: entry.stepId, mono: true },
              ]}
            />
          </DetailSection>

          {entry.command && (
            <DetailSection title="Command">
              <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">{entry.command}</p>
            </DetailSection>
          )}

          <JsonBlock title="Intent" value={entry.intent} />
          <JsonBlock title="Parameters" value={entry.params} />
          <JsonBlock title="Previous state" value={entry.previousState} />
          <JsonBlock title="New state" value={entry.newState} />
          <JsonBlock title="Error" value={entry.error} destructive />
        </>
      )}
    </RecordSheet>
  )
}

function JsonBlock({ title, value, destructive }: { title: string; value: unknown; destructive?: boolean }) {
  if (value === null || value === undefined) return null
  return (
    <DetailSection title={title}>
      <pre
        className={cn("max-h-72 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs", destructive && "border-destructive/30 text-destructive")}
        aria-label={`${title} (JSON)`}
        tabIndex={0}
      >
        {prettyJson(value)}
      </pre>
    </DetailSection>
  )
}

