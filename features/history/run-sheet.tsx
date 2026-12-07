"use client"

import { useQuery } from "@tanstack/react-query"
import { AlertTriangleIcon, ArrowUpRightIcon, CheckCircle2Icon, FlaskConicalIcon, XCircleIcon } from "lucide-react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { formatDate } from "@/kit/data/format"
import { dataKeys, useAdapter } from "@/kit/data/hooks"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { STEP_STATUS, WORKFLOW_STATUS } from "@/features/intent/status"
import { StepOutput } from "@/features/intent/step-results"
import type { ConfirmationView, StepView, WorkflowView } from "@/features/intent/types"
import { WorkflowGraph } from "@/features/intent/workflow-graph"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { useCan } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"
import { cn } from "@/lib/utils"

import { formatDuration, prettyJson } from "./format"
import { CONFIRMATION_STATUS, LOG_LEVEL, PERMISSION_DECISION, RISK_LEVEL, RUN_STATUS } from "./vocab"

/** The stored confirmation row also names who asked and who decided (user ids). */
type Confirmation = ConfirmationView & { requestedBy?: string; decidedBy?: string | null }
type Run = Omit<WorkflowView, "confirmations"> & { confirmations: Confirmation[] }

const NO_LIVE = {}
const ACTIVE = new Set(["running", "verifying", "awaiting_approval", "planned"])

function useRun(id: string | null) {
  const adapter = useAdapter<Resources>()
  return useQuery({
    queryKey: dataKeys.record("workflows", id ?? ""),
    queryFn: async () => (await adapter.get("workflows", id!)) as unknown as Run,
    enabled: id !== null,
    // A run still in progress keeps moving; refresh it while the sheet is open.
    refetchInterval: (query) => (query.state.data && ACTIVE.has(query.state.data.status) ? 4000 : false),
  })
}

export function RunSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useRun(id)
  const run = record.data
  const can = useCan()

  return (
    <Sheet open={id !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="w-full gap-0 data-[side=right]:sm:max-w-3xl">
        <SheetHeader className="border-b pe-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-heading text-lg">Workflow run</SheetTitle>
            {run && <StatusPill map={RUN_STATUS} value={run.status} />}
            {run && <StatusPill map={RISK_LEVEL} value={run.riskLevel} />}
          </div>
          <SheetDescription className="line-clamp-2">{run ? run.command : "Plan, steps, confirmations and the execution log of one run."}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4">
          {record.isError ? (
            <SheetError error={record.error} onRetry={() => record.refetch()} />
          ) : !run ? (
            <SheetLoading />
          ) : (
            <div className="flex flex-col gap-6">
              {run.error && (
                <Alert variant="destructive">
                  <AlertTriangleIcon />
                  <AlertTitle>{WORKFLOW_STATUS[run.status]?.label ?? "Failed"}</AlertTitle>
                  <AlertDescription>
                    {run.error.message}
                    {run.error.rolledBack?.length ? ` Rolled back: ${run.error.rolledBack.join(", ")}.` : null}
                  </AlertDescription>
                </Alert>
              )}
              {run.result?.summary && (
                <Alert>
                  <CheckCircle2Icon />
                  <AlertTitle>Result</AlertTitle>
                  <AlertDescription>{run.result.summary}</AlertDescription>
                </Alert>
              )}

              <DetailSection title="Run">
                <DetailList
                  items={[
                    { label: "Run id", value: run.id, mono: true },
                    { label: "Objective", value: run.objective || null },
                    ...(can("workflows:read_all") ? [{ label: "User", value: `${run.userName} (${run.userRole})` }] : []),
                    { label: "Interpreter", value: run.interpreter, mono: true },
                    { label: "Risk", value: <StatusPill map={RISK_LEVEL} value={run.riskLevel} /> },
                    {
                      label: "Simulated failure",
                      value: run.simulateFailure ? (
                        <StatusBadge tone="warning">
                          <FlaskConicalIcon className="size-3" aria-hidden />
                          On
                        </StatusBadge>
                      ) : (
                        "Off"
                      ),
                    },
                    { label: "Created", value: dateTime(run.createdAt) },
                    { label: "Started", value: run.startedAt ? dateTime(run.startedAt) : null },
                    { label: "Finished", value: run.completedAt ? dateTime(run.completedAt) : null },
                    { label: "Duration", value: formatDuration(run.durationMs), mono: true },
                  ]}
                />
              </DetailSection>

              <DetailSection title="Plan">
                {run.plan?.steps?.length ? (
                  <WorkflowGraph workflow={run as WorkflowView} live={NO_LIVE} />
                ) : (
                  <p className="text-sm text-muted-foreground">No plan was made for this run{run.status === "denied" || run.status === "needs_clarification" ? ` (${WORKFLOW_STATUS[run.status].label.toLowerCase()})` : ""}.</p>
                )}
              </DetailSection>

              <DetailSection title={`Steps (${run.steps.length})`}>
                {run.steps.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No steps were recorded.</p>
                ) : (
                  <ol className="flex flex-col divide-y rounded-lg border">
                    {run.steps.map((step) => (
                      <StepRow key={step.id} step={step} />
                    ))}
                  </ol>
                )}
              </DetailSection>

              <DetailSection title={`Confirmations (${run.confirmations.length})`}>
                {run.confirmations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No step in this run needed a confirmation.</p>
                ) : (
                  <ul className="flex flex-col divide-y rounded-lg border">
                    {run.confirmations.map((confirmation) => (
                      <ConfirmationRow key={confirmation.id} confirmation={confirmation} run={run} />
                    ))}
                  </ul>
                )}
              </DetailSection>

              <DetailSection title={`Execution log (${run.logs.length})`}>
                {run.logs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing was logged for this run.</p>
                ) : (
                  <ol className="flex max-h-96 flex-col divide-y overflow-y-auto rounded-lg border" aria-label="Execution log">
                    {run.logs.map((log) => (
                      <li key={log.id} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
                        <span className="flex flex-wrap items-center gap-2">
                          <StatusPill map={LOG_LEVEL} value={log.level} />
                          <span className="font-mono text-xs">{log.event}</span>
                          <time dateTime={log.createdAt} className="ms-auto font-mono text-xs text-muted-foreground tabular-nums">
                            {formatDate(log.createdAt, "time")}
                          </time>
                        </span>
                        <span className={cn("text-xs", log.level === "error" ? "text-destructive" : "text-muted-foreground")}>{log.message}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </DetailSection>
            </div>
          )}
        </div>

        {run && (
          <SheetFooter className="flex-row flex-wrap border-t">
            <Button variant="outline" render={<Link href={`/studio?run=${encodeURIComponent(run.id)}`} />} nativeButton={false}>
              Open in Intent Studio
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            {can("audit:read") && (
              <Button variant="outline" render={<Link href={`/audit?workflow=${encodeURIComponent(run.id)}`} />} nativeButton={false}>
                Audit records
                <ArrowUpRightIcon data-icon="inline-end" />
              </Button>
            )}
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  )
}

function StepRow({ step }: { step: StepView }) {
  const visual = STEP_STATUS[step.status]
  const Icon = visual.icon
  const duration = formatDuration(step.durationMs)
  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={cn("size-4 shrink-0 text-muted-foreground", visual.spin && "animate-spin")} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {step.position + 1}. {step.title}
        </span>
        <StatusBadge tone={visual.tone}>{visual.label}</StatusBadge>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="font-mono">{step.tool}</span>
        <span>
          Attempts <span className="font-mono text-foreground tabular-nums">{step.attempts}/{step.maxAttempts}</span>
        </span>
        <span className="flex items-center gap-1">
          Permission <StatusPill map={PERMISSION_DECISION} value={step.permissionDecision} />
        </span>
        {step.requiresConfirmation && <Badge variant="outline">Needs confirmation</Badge>}
        {duration && <span className="font-mono tabular-nums">{duration}</span>}
      </div>
      {step.verification && (
        <p className={cn("flex items-start gap-1.5 text-xs", step.verification.ok ? "text-success" : "text-destructive")}>
          {step.verification.ok ? <CheckCircle2Icon className="mt-px size-3.5 shrink-0" aria-hidden /> : <XCircleIcon className="mt-px size-3.5 shrink-0" aria-hidden />}
          <span>
            <span className="sr-only">{step.verification.ok ? "Verified: " : "Verification failed: "}</span>
            {step.verification.message}
          </span>
        </p>
      )}
      {step.error && (
        <div className="flex flex-col gap-1 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
          <span className="font-medium text-destructive">
            {step.error.kind}
            {step.error.retryable ? " (retryable)" : ""}
          </span>
          <span>{step.error.message}</span>
          {step.error.details !== undefined && step.error.details !== null && <pre className="max-h-40 overflow-auto text-xs text-muted-foreground">{prettyJson(step.error.details)}</pre>}
        </div>
      )}
      {step.status === "completed" && step.output && <StepOutput step={step} />}
    </li>
  )
}

function ConfirmationRow({ confirmation, run }: { confirmation: Confirmation; run: Run }) {
  const step = run.steps.find((candidate) => candidate.id === confirmation.stepId)
  const decider = confirmation.decidedBy ? (confirmation.decidedBy === run.userId ? run.userName : confirmation.decidedBy) : null
  return (
    <li className="flex flex-col gap-1 px-3 py-2 text-sm">
      <span className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{step ? step.title : confirmation.summary}</span>
        <StatusPill map={CONFIRMATION_STATUS} value={confirmation.status} />
      </span>
      {step && <span className="text-xs text-muted-foreground">{confirmation.summary}</span>}
      <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span>Requested {dateTime(confirmation.requestedAt)}</span>
        {confirmation.decidedAt ? (
          <span>
            Decided {dateTime(confirmation.decidedAt)}
            {decider ? <> by <span className={cn(decider === confirmation.decidedBy && "font-mono")}>{decider}</span></> : null}
          </span>
        ) : confirmation.status === "pending" ? (
          <span>Expires {dateTime(confirmation.expiresAt)}</span>
        ) : null}
      </span>
    </li>
  )
}
