"use client"

import { useQuery } from "@tanstack/react-query"
import { ArrowUpIcon, CheckIcon, CornerDownRightIcon, GaugeIcon, HistoryIcon, MessageCircleQuestionIcon, Loader2Icon, PlayIcon, RotateCcwIcon, RotateCwIcon, ShieldAlertIcon, ShieldCheckIcon, SquareIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Progress } from "@/components/ui/progress"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useSession } from "@/features/session/session-context"
import { formatDate, formatNumber, formatRelative } from "@/kit/data/format"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { getJson } from "@/lib/client/fetch"
import type { ListResult } from "@/lib/queries/common"
import { cn } from "@/lib/utils"
import { efficiencyFor } from "@/lib/metrics/manual-cost"
import { recoveryOptions } from "@/lib/workflow/errors"
import type { RunCheck, StepVerification } from "@/lib/workflow/events"

import { sentence } from "./text"
import { consumeAutorun } from "./autorun"
import { runProgress, stepState, useRunStore, type SimulateMode } from "./run-store"
import { RISK_TONE, STEP_STATUS, SUGGESTED_OBJECTIVES, WORKFLOW_STATUS } from "./status"
import { StepOutput } from "./step-results"
import type { WorkflowView } from "./types"
import { WorkflowGraph } from "./workflow-graph"

type RecentRun = { id: string; command: string; status: keyof typeof WORKFLOW_STATUS; createdAt: string; steps: number; completedSteps: number; retries: number; durationMs: number | null }

function Composer() {
  const params = useSearchParams()
  const [command, setCommand] = useState(() => params.get("prompt") ?? "")
  const [simulate, setSimulate] = useState<SimulateMode>(() => simulateFromParam(params.get("simulateFailure")))
  const start = useRunStore((state) => state.start)
  const reset = useRunStore((state) => state.reset)
  const router = useRouter()
  const phase = useRunStore((state) => state.phase)
  const autoApply = useRunStore((state) => state.autoApply)
  const setAutoApply = useRunStore((state) => state.setAutoApply)
  const busy = phase === "interpreting" || phase === "streaming"
  const ref = useRef<HTMLTextAreaElement>(null)
  // The run on screen is the context for a follow-up ("export them", "cancel the first one") until the user detaches it.
  const previous = useRunStore((state) => (state.workflow && state.status === "completed" ? state.workflow : null))
  const [detachedFrom, setDetachedFrom] = useState<string | null>(null)
  const context = previous && previous.id !== detachedFrom ? previous : null

  // A new ?prompt= (from ⌘K or a quick command) replaces the text, without an effect.
  const prompt = params.get("prompt")
  const [seenPrompt, setSeenPrompt] = useState(prompt)
  if (prompt !== seenPrompt) {
    setSeenPrompt(prompt)
    if (prompt) setCommand(prompt)
  }

  // From ⌘K "Run as an intent": run once, only with the nonce the palette left in this tab (./autorun.ts).
  const autorun = params.get("autorun")
  useEffect(() => {
    const text = prompt?.trim()
    if (!text || busy || !consumeAutorun(autorun)) return
    void start(text, { simulateFailure: false, contextWorkflowId: null })
  }, [autorun, prompt, busy, start])

  const submit = () => {
    const text = command.trim()
    if (!text || busy) return
    void start(text, { simulateFailure: simulate, contextWorkflowId: context?.id ?? null })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>What do you want to accomplish?</CardTitle>
        <CardDescription>Describe the outcome. WebIntentOS plans it with registered tools, checks your permissions on the server, asks before sensitive changes and updates the app as it goes.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="relative"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Label htmlFor="intent-command" className="sr-only">
            Objective
          </Label>
          {context && (
            <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              <CornerDownRightIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">
                Follow-up to <span className="text-foreground">{context.objective}</span>. Commands like “export them” or “cancel the first one” use its results.
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  // A fresh start clears the previous run from the screen and the address, not only the follow-up link.
                  setDetachedFrom(context.id)
                  reset()
                  setCommand("")
                  router.replace("/studio", { scroll: false })
                  ref.current?.focus()
                }}
              >
                Start fresh
              </Button>
            </div>
          )}
          <Textarea
            id="intent-command"
            ref={ref}
            value={command}
            maxLength={500}
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                submit()
              }
            }}
            placeholder={context ? "Ask a follow-up, e.g. “Export them as CSV” or “Only the last 30 days”" : "For example: Show pending orders and export them as CSV"}
            className="min-h-24 resize-none pe-14 text-base"
            disabled={busy}
          />
          <Button type="submit" size="icon" className="absolute end-3 bottom-3" disabled={busy || !command.trim()} aria-label="Run objective">
            {busy ? <Loader2Icon className="animate-spin" /> : <ArrowUpIcon />}
          </Button>
        </form>
        <div className="flex flex-wrap gap-2" aria-label="Suggested objectives">
          {SUGGESTED_OBJECTIVES.map((suggestion) => (
            <Button
              key={suggestion}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto py-1 text-start whitespace-normal"
              disabled={busy}
              onClick={() => {
                setCommand(suggestion)
                ref.current?.focus()
              }}
            >
              {suggestion}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4 text-sm">
          <div className="flex items-center gap-2">
            <Switch id="auto-apply" checked={autoApply} onCheckedChange={setAutoApply} />
            <Label htmlFor="auto-apply" className="font-normal">
              Update the app as the workflow runs (navigation, filters, downloads)
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="simulate-failure" className="font-normal">
              Demo failure
            </Label>
            <NativeSelect id="simulate-failure" size="sm" value={simulate || "off"} onChange={(event) => setSimulate(event.target.value === "off" ? false : (event.target.value as SimulateMode))}>
              <NativeSelectOption value="off">Off</NativeSelectOption>
              <NativeSelectOption value="transient">One transient failure (retried)</NativeSelectOption>
              <NativeSelectOption value="verification">Verification fails (rolled back)</NativeSelectOption>
            </NativeSelect>
          </div>
          <span className="text-xs text-muted-foreground">{command.length}/500 · Enter to run, Shift+Enter for a new line</span>
        </div>
      </CardContent>
    </Card>
  )
}

/** ?simulateFailure=1 (or "verification") turns on the forced postcondition failure; "transient" the retried one. */
function simulateFromParam(value: string | null): SimulateMode {
  if (value === "1" || value === "verification") return "verification"
  if (value === "transient") return "transient"
  return false
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function Interpretation({ workflow }: { workflow: WorkflowView }) {
  const session = useSession()
  const intent = workflow.intent
  const filters = Object.entries(intent.filters).filter(([, value]) => value !== null && !(Array.isArray(value) && value.length === 0))
  const granted = new Set(session.permissions)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Interpretation</CardTitle>
        <CardDescription>&ldquo;{workflow.command}&rdquo;</CardDescription>
        {intent.followUp && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <CornerDownRightIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              {intent.followUp.note} Interpreted as <span className="text-foreground">&ldquo;{intent.followUp.resolvedCommand}&rdquo;</span>.
            </span>
          </p>
        )}
        <CardAction>
          <StatusBadge tone="muted" dot={false}>
            {workflow.interpreter === "rules" ? "Rule interpreter" : workflow.interpreter.replace(/^llm:/, "Model: ")}
          </StatusBadge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Objective">{intent.objective}</Field>
          <Field label="Module · operation">
            <span className="capitalize">{intent.module}</span> · <span className="capitalize">{[intent.operation, ...intent.additionalOperations].join(" + ")}</span>
          </Field>
          <Field label="Expected output">
            <span className="capitalize">{intent.expectedOutput}</span>
          </Field>
          <Field label="Risk (from the tool registry)">
            <StatusBadge tone={RISK_TONE[workflow.riskLevel] ?? "muted"} className="capitalize">
              {workflow.riskLevel}
            </StatusBadge>
          </Field>
        </dl>
        {(filters.length > 0 || intent.entities.length > 0 || intent.limit) && (
          <div className="flex flex-wrap gap-1.5">
            {intent.entities.map((entity) => (
              <StatusBadge key={entity.reference} tone="info" dot={false}>
                {entity.type}: {entity.reference}
              </StatusBadge>
            ))}
            {filters.map(([key, value]) => (
              <StatusBadge key={key} tone="neutral" dot={false}>
                {key}: {typeof value === "object" && value && "preset" in value ? String((value as { preset: string }).preset).replaceAll("_", " ") : Array.isArray(value) ? value.join(", ") : String(value)}
              </StatusBadge>
            ))}
            {intent.limit ? (
              <StatusBadge tone="neutral" dot={false}>
                limit: {intent.limit}
              </StatusBadge>
            ) : null}
            {intent.targetStatus ? (
              <StatusBadge tone="neutral" dot={false}>
                new status: {intent.targetStatus}
              </StatusBadge>
            ) : null}
          </div>
        )}
        {workflow.plan.requiredPermissions.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Permissions checked on the server for your role ({session.role})</span>
            <div className="flex flex-wrap gap-1.5">
              {workflow.plan.requiredPermissions.map((permission) => (
                <StatusBadge key={permission} tone={granted.has(permission) ? "success" : "danger"} dot={false}>
                  {granted.has(permission) ? <ShieldCheckIcon className="size-3" aria-hidden /> : <ShieldAlertIcon className="size-3" aria-hidden />}
                  {permission}
                  <span className="sr-only">{granted.has(permission) ? " granted" : " missing"}</span>
                </StatusBadge>
              ))}
            </div>
          </div>
        )}
        {(workflow.plan.steps.length > 0 || workflow.plan.optimizations.length > 0 || intent.fallbackReason) && (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {workflow.plan.steps.length > 0 && (
              <li>
                <PlanShape plan={workflow.plan} />
              </li>
            )}
            {workflow.plan.steps.length > 0 && (
              <li>
                <EfficiencyBadge steps={workflow.plan.steps} />
              </li>
            )}
            {workflow.plan.optimizations.map((note) => (
              <li key={note}>{note}</li>
            ))}
            {intent.fallbackReason && <li>{intent.fallbackReason}</li>}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`

/** The drafted plan against the optimized one: what the optimizer removed and how many rounds the engine needs. */
function PlanShape({ plan }: { plan: WorkflowView["plan"] }) {
  const source = plan.source === "template" ? "deterministic template" : "validated model proposal"
  const after = `${plural(plan.steps.length, "step")} in ${plural(plan.depth, "stage")}`
  if (!plan.before) return <>Plan: {after} ({source}).</>
  const changed = plan.before.steps !== plan.steps.length || plan.before.depth !== plan.depth
  return (
    <>
      Plan ({source}): drafted {plural(plan.before.steps, "step")} in {plural(plan.before.depth, "stage")}
      {changed ? (
        <>
          {" "}
          → optimized to <span className="font-medium text-foreground">{after}</span>.
        </>
      ) : (
        <>, already minimal.</>
      )}
      {plan.depth < plan.steps.length && <> Steps in the same stage run in parallel.</>}
    </>
  )
}

/** "Manual: 9 clicks across 3 pages → WebIntentOS: 1 intent, 3 steps", from a static per-tool estimate (lib/metrics/manual-cost.ts). */
function EfficiencyBadge({ steps }: { steps: { tool: string; input: Record<string, unknown> }[] }) {
  const efficiency = efficiencyFor(steps)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" title="Estimated by walking the shortest manual path on the existing screens; not measured from users.">
      <StatusBadge tone="info" dot={false}>
        <GaugeIcon className="size-3" aria-hidden />
        {efficiency.label}
      </StatusBadge>
      <span>(estimate)</span>
    </span>
  )
}

/** Expected and found values of a check, with ✓ or a red ✗. */
function CheckLine({ expected, found, ok, note }: { expected: string; found: string; ok: boolean; note?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-1 text-xs", ok ? "text-success" : "font-medium text-destructive")}>
      {ok ? <ShieldCheckIcon className="size-3" aria-hidden /> : <ShieldAlertIcon className="size-3" aria-hidden />}
      <span>
        Expected: {expected} · Found: {found} {ok ? "✓" : "✗"}
      </span>
      <span className="sr-only">{ok ? "verified" : "verification failed"}</span>
      {note && <span className="text-muted-foreground">({note})</span>}
    </p>
  )
}

function StepVerificationLine({ verification }: { verification: StepVerification }) {
  if (verification.field) {
    return <CheckLine expected={`${verification.field} = ${String(verification.expected)}`} found={`${verification.field} = ${String(verification.actual)}`} ok={verification.ok} note={verification.rechecked ? "re-read twice" : undefined} />
  }
  return (
    <p className={cn("flex items-center gap-1 text-xs", verification.ok ? "text-success" : "font-medium text-destructive")}>
      {verification.ok ? <ShieldCheckIcon className="size-3" aria-hidden /> : <ShieldAlertIcon className="size-3" aria-hidden />}
      {verification.ok ? "Verified" : "Not verified"}: {verification.message} {verification.ok ? "✓" : "✗"}
    </p>
  )
}

/** The verifying phase: result counts, filters applied against the intent, and every postcondition. */
function RunChecks({ checks }: { checks: RunCheck[] }) {
  if (!checks.length) return null
  const failed = checks.filter((check) => !check.ok).length
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border p-3">
      <p className="text-sm font-medium">Verification {failed ? <span className="text-destructive">· {failed} failed</span> : <span className="text-success">· all passed</span>}</p>
      <ul className="flex flex-col gap-1">
        {checks.map((check) => (
          <li key={check.label} className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">{check.label}</span>
            <CheckLine expected={check.expected} found={check.actual} ok={check.ok} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The server's question: one-click options and a free-text answer, merged into the same workflow and re-planned. */
function ClarificationCard({ workflow }: { workflow: WorkflowView }) {
  const answer = useRunStore((state) => state.answer)
  const busy = useRunStore((state) => state.busy)
  const phase = useRunStore((state) => state.phase)
  const [text, setText] = useState("")
  const clarification = workflow.intent.clarification
  if (!clarification) return null
  const disabled = busy || phase === "interpreting" || phase === "streaming"
  const unsupported = clarification.field === "objective"
  return (
    <Alert className="border-warning bg-warning/5" role="region" aria-labelledby="clarify-title">
      <MessageCircleQuestionIcon className="text-warning" />
      <AlertTitle id="clarify-title">{unsupported ? "Not supported, so nothing was run" : "One question before planning"}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <p className="text-foreground">{clarification.question}</p>
        {clarification.options.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label="Answers">
            {clarification.options.map((option) => (
              <Button key={option.value} variant="outline" size="sm" className="h-auto py-1.5 text-start whitespace-normal" disabled={disabled} onClick={() => void answer({ value: option.value })}>
                {option.label}
              </Button>
            ))}
          </div>
        )}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (text.trim()) void answer({ text: text.trim() })
          }}
        >
          <Label htmlFor="clarify-answer" className="sr-only">
            Your answer
          </Label>
          <Input id="clarify-answer" value={text} maxLength={300} onChange={(event) => setText(event.target.value)} placeholder={unsupported ? "Or describe it differently" : "Or type your answer"} className="max-w-md flex-1" disabled={disabled} />
          <Button type="submit" size="sm" disabled={disabled || !text.trim()}>
            Answer
          </Button>
        </form>
        <p className="text-xs">Your answer is added to this request and it is planned again; nothing runs until then.</p>
      </AlertDescription>
    </Alert>
  )
}

function ConfirmationCard() {
  const confirmation = useRunStore((state) => state.confirmation)
  const decide = useRunStore((state) => state.decide)
  const busy = useRunStore((state) => state.busy)
  const load = useRunStore((state) => state.load)
  const workflowId = useRunStore((state) => state.workflow?.id)
  const expiresAt = confirmation?.expiresAt

  // When the window closes, reload: the server closes the expired approval, so the card does not linger with buttons that can only fail.
  useEffect(() => {
    if (!expiresAt || !workflowId) return
    const timer = window.setTimeout(() => void load(workflowId), Math.max(0, new Date(expiresAt).getTime() - Date.now()) + 1_000)
    return () => window.clearTimeout(timer)
  }, [expiresAt, workflowId, load])

  if (!confirmation) return null
  const items = ((confirmation.details as { items?: Record<string, unknown>[] } | null)?.items ?? []) as Record<string, unknown>[]
  return (
    <Alert className="border-warning bg-warning/5" role="alertdialog" aria-labelledby="confirm-title">
      <ShieldAlertIcon className="text-warning" />
      <AlertTitle id="confirm-title" className="flex flex-wrap items-center gap-2">
        Approval needed before step {confirmation.stepKey.toUpperCase()}
        <StatusBadge tone={RISK_TONE[confirmation.riskLevel] ?? "warning"} className="capitalize">
          {confirmation.riskLevel} risk
        </StatusBadge>
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <p className="text-foreground">{confirmation.summary}</p>
        {items.length > 0 && (
          <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-md border bg-background p-2 text-xs">
            {items.map((item, index) => (
              <li key={index} className="flex justify-between gap-3">
                <span>
                  {String(item.sku ?? "")} {String(item.name ?? "")}
                </span>
                <span className="tabular-nums">
                  {item.quantity !== undefined ? `${formatNumber(Number(item.quantity))} units` : ""} {item.estimatedCost ? `· ${String(item.estimatedCost)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs">Nothing has changed yet. The change runs only after you approve; this approval expires {formatRelative(confirmation.expiresAt)}.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void decide("approved")} disabled={busy}>
            <CheckIcon data-icon="inline-start" />
            Approve and continue
          </Button>
          <Button variant="outline" onClick={() => void decide("rejected")} disabled={busy}>
            <XIcon data-icon="inline-start" />
            Reject
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

function RunCard({ workflow }: { workflow: WorkflowView }) {
  const live = useRunStore((state) => state.live)
  const status = useRunStore((state) => state.status) ?? workflow.status
  const phase = useRunStore((state) => state.phase)
  const busy = useRunStore((state) => state.busy)
  const cancel = useRunStore((state) => state.cancel)
  const run = useRunStore((state) => state.run)
  const checks = useRunStore((state) => state.checks) ?? workflow.result?.checks ?? null
  const steps = workflow.plan.steps
  const { done, percent } = runProgress(steps.map((step) => stepState(workflow, live, step.id).status), status)
  const visual = WORKFLOW_STATUS[status]
  const Icon = visual.icon

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Workflow
          <StatusBadge tone={visual.tone} dot={false}>
            <Icon className={cn("size-3", visual.spin && "animate-spin")} aria-hidden />
            {visual.label}
          </StatusBadge>
          {workflow.simulateFailure && (
            <StatusBadge tone="warning" dot={false}>
              Demo failure on
            </StatusBadge>
          )}
        </CardTitle>
        <CardDescription>
          {workflow.id} · started {formatDate(workflow.createdAt, "datetime")}
        </CardDescription>
        <CardAction className="flex gap-2">
          {status === "planned" && phase !== "streaming" && (
            <Button size="sm" onClick={() => void run(workflow.id)}>
              <PlayIcon data-icon="inline-start" />
              Resume
            </Button>
          )}
          {(status === "running" || status === "verifying" || status === "awaiting_approval" || status === "planned") && (
            <Button size="sm" variant="outline" onClick={() => void cancel()} disabled={busy || workflow.cancelRequested}>
              <SquareIcon data-icon="inline-start" />
              Cancel
            </Button>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Progress value={percent} className="flex-1" aria-label="Workflow progress" />
          <span className="text-sm text-muted-foreground tabular-nums">
            {done}/{steps.length} steps
          </span>
        </div>
        <WorkflowGraph workflow={workflow} live={live} />
        <ol className="flex flex-col divide-y rounded-lg border">
          {steps.map((step) => {
            const state = stepState(workflow, live, step.id)
            const stepVisual = STEP_STATUS[state.status]
            const StepIcon = stepVisual.icon
            const stored = workflow.steps.find((entry) => entry.stepKey === step.id)
            return (
              <li key={step.id} className="flex flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StepIcon className={cn("size-4", stepVisual.spin && "animate-spin", stepVisual.tone === "danger" && "text-destructive", stepVisual.tone === "success" && "text-success")} aria-hidden />
                  <span className="text-sm font-medium">
                    {step.id.toUpperCase()} · {step.title}
                  </span>
                  <StatusBadge tone={stepVisual.tone}>{stepVisual.label}</StatusBadge>
                  {state.attempt > 1 && <span className="text-xs text-muted-foreground">attempt {state.attempt} of {state.maxAttempts}</span>}
                  {state.durationMs !== null && state.status === "completed" && <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(state.durationMs)} ms</span>}
                </div>
                <p className="text-xs text-muted-foreground">
                  {sentence(step.reason)} Expected: {sentence(step.expectedResult)}{step.dependsOn.length ? ` Waits for ${step.dependsOn.join(", ").toUpperCase()}.` : ""}
                </p>
                {state.status === "retrying" && state.error && (
                  <p className="text-xs text-warning-foreground dark:text-warning">
                    {state.error.message} Retrying{state.nextRetryMs ? ` in ${(state.nextRetryMs / 1000).toFixed(1)}s` : ""} with exponential backoff.
                  </p>
                )}
                {state.status === "failed" && state.error && <p className="text-xs text-destructive">{state.error.message}</p>}
                {state.summary && state.status !== "failed" && <p className="text-sm">{state.summary}</p>}
                {state.status === "verifying" && !state.verification && <p className="text-xs text-muted-foreground">Re-reading the record to confirm the change…</p>}
                {state.verification && <StepVerificationLine verification={state.verification} />}
                {(stored?.status === "completed" || stored?.status === "skipped") && stored.output && <StepOutput step={stored} />}
              </li>
            )
          })}
        </ol>
        {checks && <RunChecks checks={checks} />}
      </CardContent>
    </Card>
  )
}

function Outcome({ workflow }: { workflow: WorkflowView }) {
  const status = useRunStore((state) => state.status) ?? workflow.status
  const message = useRunStore((state) => state.message)
  const retry = useRunStore((state) => state.retry)
  const rollback = useRunStore((state) => state.rollback)
  const start = useRunStore((state) => state.start)
  const busy = useRunStore((state) => state.busy)
  const phase = useRunStore((state) => state.phase)
  if (phase === "streaming") return null

  const hasWrites = workflow.steps.some((step) => step.status === "completed" && ["createRestockTask", "updateOrderStatus", "updateTicketStatus", "generateReport"].includes(step.tool))
  const rolledBack = workflow.steps.some((step) => step.status === "rolled_back")

  if (status === "needs_clarification" && workflow.intent.injection) {
    return (
      <Alert variant="destructive">
        <ShieldAlertIcon />
        <AlertTitle>Refused: possible prompt injection</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <p>{workflow.error?.message ?? message}</p>
          <p className="text-xs">Reason: the request {workflow.intent.injection.join(" and ")}. It was screened before any model or tool saw it.</p>
          <Button variant="outline" size="sm" className="self-start" render={<Link href={`/audit?workflow=${workflow.id}`} />} nativeButton={false}>
            View audit record
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (status === "needs_clarification") {
    if (workflow.intent.clarification) return <ClarificationCard workflow={workflow} />
    return (
      <Alert>
        <AlertTitle>Need a little more detail</AlertTitle>
        <AlertDescription>{workflow.error?.message ?? message}</AlertDescription>
      </Alert>
    )
  }
  if (status === "denied") {
    return (
      <Alert variant="destructive">
        <ShieldAlertIcon />
        <AlertTitle>Permission denied</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <p className="font-medium">{workflow.error?.message}</p>
          <p className="text-xs">The server checked every planned step against your role before anything ran. This attempt is recorded in the audit trail.</p>
          <Button variant="outline" size="sm" className="self-start" render={<Link href={`/audit?workflow=${workflow.id}`} />} nativeButton={false}>
            View audit record
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (status === "failed" && workflow.error?.kind === "interpretation_failed") {
    return (
      <Alert variant="destructive">
        <AlertTitle>The request could not be interpreted</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <p>{workflow.error.message}</p>
          <p className="text-xs">This attempt is recorded as failed in the audit log.</p>
          <Button size="sm" className="self-start" onClick={() => void start(workflow.command, { simulateFailure: false })} disabled={busy}>
            <RotateCwIcon data-icon="inline-start" />
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (status === "rolled_back" && workflow.error?.kind === "verification_failed") {
    return (
      <Alert variant="destructive">
        <RotateCcwIcon />
        <AlertTitle>Rolled back: the change could not be confirmed</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <p>{workflow.result?.summary ?? workflow.error.message}</p>
          <p className="text-xs">The expected and found values, the rollback and its outcome are in the audit log.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" render={<Link href={`/audit?workflow=${workflow.id}`} />} nativeButton={false}>
              View audit record
            </Button>
            <Button size="sm" variant="outline" onClick={() => void start(workflow.command, { simulateFailure: false })} disabled={busy}>
              Run again
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    )
  }
  if (status === "failed") {
    const kind = workflow.error?.kind ?? "internal"
    return (
      <Alert variant="destructive">
        <AlertTitle>The workflow stopped</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <p>{workflow.error?.message}</p>
          {workflow.error?.rolledBack && workflow.error.rolledBack.length > 0 && <p className="text-xs">Completed changes were compensated: {workflow.error.rolledBack.join(" ")}</p>}
          <div>
            <p className="text-xs font-medium">Recovery options</p>
            <ul className="list-disc ps-5 text-xs">
              {recoveryOptions(kind).map((option) => (
                <li key={option}>{option}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            {!rolledBack && kind !== "permission_denied" && (
              <Button size="sm" onClick={() => void retry()} disabled={busy}>
                <RotateCwIcon data-icon="inline-start" />
                Retry from the failed step
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => void start(workflow.command, { simulateFailure: false })} disabled={busy}>
              Run again
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    )
  }
  if (status === "completed" || status === "cancelled" || status === "rolled_back") {
    return (
      <Alert>
        <CheckIcon />
        <AlertTitle>{status === "completed" ? "Done" : status === "rolled_back" ? "Rolled back" : "Cancelled"}</AlertTitle>
        <AlertDescription className="flex flex-col gap-3">
          <p>{workflow.result?.summary ?? message}</p>
          <div className="flex flex-wrap gap-2">
            {status === "completed" && hasWrites && (
              <Button size="sm" variant="outline" onClick={() => void rollback()} disabled={busy}>
                <RotateCcwIcon data-icon="inline-start" />
                Roll back changes
              </Button>
            )}
            <Button size="sm" variant="outline" render={<Link href={`/history?run=${workflow.id}`} />} nativeButton={false}>
              <HistoryIcon data-icon="inline-start" />
              Execution record
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    )
  }
  return null
}

function ActivityFeed({ workflow }: { workflow: WorkflowView }) {
  const feed = useRunStore((state) => state.feed)
  const phase = useRunStore((state) => state.phase)
  const entries = phase === "streaming" || workflow.logs.length === 0 ? feed.map((entry, index) => ({ id: index, level: entry.level, message: entry.message, at: new Date(entry.at).toISOString() })) : workflow.logs.map((log) => ({ id: log.id, level: log.level, message: log.message, at: log.createdAt }))
  if (entries.length === 0) return null
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Execution log</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="flex max-h-72 flex-col gap-1 overflow-y-auto font-mono text-xs" aria-live="polite">
          {entries.map((entry) => (
            <li key={entry.id} className={cn("flex gap-2", entry.level === "error" && "text-destructive", entry.level === "warn" && "text-warning-foreground dark:text-warning")}>
              <span className="shrink-0 text-muted-foreground tabular-nums">{formatDate(entry.at, "time")}</span>
              <span>{entry.message}</span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  )
}

function RecentRuns() {
  const load = useRunStore((state) => state.load)
  const current = useRunStore((state) => state.workflow?.id)
  const status = useRunStore((state) => state.status)
  const router = useRouter()
  const { data } = useQuery({
    queryKey: ["kit", "workflows", "studio-recent", status, current],
    queryFn: () => getJson<ListResult<RecentRun>>(`/api/data/workflows?query=${encodeURIComponent(JSON.stringify({ page: 1, pageSize: 8, sort: [{ id: "createdAt", desc: true }], filters: {} }))}`),
  })
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Your recent runs</CardTitle>
        <CardAction>
          <Button variant="ghost" size="sm" render={<Link href="/history" />} nativeButton={false}>
            All
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!data ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No runs yet. Try one of the suggestions.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.rows.map((row) => {
              const visual = WORKFLOW_STATUS[row.status]
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className={cn("flex w-full flex-col gap-1 rounded-md px-2 py-1.5 text-start hover:bg-muted", row.id === current && "bg-muted")}
                    onClick={() => {
                      router.replace(`/studio?run=${row.id}`, { scroll: false })
                      void load(row.id)
                    }}
                  >
                    <span className="line-clamp-2 text-sm">{row.command}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      <StatusBadge tone={visual.tone} className="h-4 px-1 text-[10px]">
                        {visual.label}
                      </StatusBadge>
                      {formatRelative(row.createdAt)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function IntentStudio() {
  const params = useSearchParams()
  const workflow = useRunStore((state) => state.workflow)
  const phase = useRunStore((state) => state.phase)
  const error = useRunStore((state) => state.error)
  const load = useRunStore((state) => state.load)
  const start = useRunStore((state) => state.start)
  const lastRequest = useRunStore((state) => state.lastRequest)
  const runId = params.get("run")

  useEffect(() => {
    if (runId && runId !== useRunStore.getState().workflow?.id) void load(runId)
  }, [load, runId])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Intent Studio" description="Turn an objective into a validated, permission-checked workflow that runs against real records and updates the app." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Composer />
          {phase === "interpreting" && (
            <Card>
              <CardContent className="flex items-center gap-3 py-2 text-sm text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
                Interpreting the objective and validating a plan…
              </CardContent>
            </Card>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Something went wrong</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <p>{error}</p>
                {lastRequest && phase !== "streaming" && (
                  <Button size="sm" className="self-start" onClick={() => void start(lastRequest.command, { simulateFailure: lastRequest.simulateFailure, contextWorkflowId: lastRequest.contextWorkflowId })}>
                    <RotateCwIcon data-icon="inline-start" />
                    Retry
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}
          {workflow && (
            <>
              <Interpretation workflow={workflow} />
              <ConfirmationCard />
              <Outcome workflow={workflow} />
              {workflow.plan.steps.length > 0 && <RunCard workflow={workflow} />}
              <ActivityFeed workflow={workflow} />
            </>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <RecentRuns />
        </div>
      </div>
    </div>
  )
}
