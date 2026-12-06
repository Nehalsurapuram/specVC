import { HandIcon, InfoIcon, MousePointerClickIcon, PlayIcon, TimerIcon, WorkflowIcon } from "lucide-react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { RISK_TONE } from "@/features/intent/status"
import { formatNumber } from "@/kit/data/format"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { BASELINE_METHOD, type ManualActionKind } from "@/lib/metrics/baselines"
import { formatDurationMs } from "@/lib/metrics/format"
import type { TemplateSummary } from "@/lib/metrics/templates"

const KIND_LABEL: Record<ManualActionKind, string> = { visit: "page", click: "click", filter: "filter", input: "input" }

const MISSING_RECORD: Record<string, string> = {
  pendingOrder: "No pending order exists right now, so there is no order to run this example on.",
  unresolvedTicket: "No open ticket exists right now, so there is no ticket to run this example on.",
}

export function TemplatesTab({ templates, scopeAll }: { templates: TemplateSummary[]; scopeAll: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <InfoIcon />
        <AlertTitle>How to read these comparisons</AlertTitle>
        <AlertDescription>
          <p>
            <strong className="font-medium text-foreground">Plans</strong> are built live by the planner from each example command, exactly as the Intent Studio would. <strong className="font-medium text-foreground">Manual baselines are estimates:</strong> {BASELINE_METHOD}{" "}
            <strong className="font-medium text-foreground">Durations</strong> are averages of completed runs recorded in the workflow history ({scopeAll ? "all users" : "your runs"}); when there are none, none is shown.
          </p>
        </AlertDescription>
      </Alert>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {templates.map((template) => (
          <TemplateCard key={template.baseline.id} template={template} />
        ))}
      </div>
    </div>
  )
}

function TemplateCard({ template }: { template: TemplateSummary }) {
  const { baseline, plan, command, runs } = template
  const approvalSteps = plan?.steps.filter((step) => step.requiresConfirmation).length ?? 0
  return (
    <Card>
      <CardHeader>
        <CardTitle>{baseline.title}</CardTitle>
        <CardDescription className="font-mono text-xs">“{command ?? baseline.example}”</CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-1.5">
          {plan && <StatusBadge tone={RISK_TONE[plan.riskLevel] ?? "neutral"}>{plan.riskLevel} risk</StatusBadge>}
          {template.approvalRequired ? (
            <StatusBadge tone="warning" dot={false}>
              <HandIcon className="size-3" />
              Approval required
            </StatusBadge>
          ) : (
            <StatusBadge tone="muted" dot={false}>
              No approval
            </StatusBadge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {plan ? (
          <ol className="flex flex-col gap-1.5">
            {plan.steps.map((step, index) => (
              <li key={step.id} className="flex items-start gap-2 text-sm">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs tabular-nums">{index + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <code className="font-mono text-xs font-medium">{step.tool}</code>
                    {step.requiresConfirmation && (
                      <Badge variant="outline" className="h-4 px-1 text-[10px]">
                        approval
                      </Badge>
                    )}
                    {step.dependsOn.length > 0 && <span className="text-xs text-muted-foreground">after step {step.dependsOn.map((id) => plan.steps.findIndex((other) => other.id === id) + 1).join(", ")}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">{step.reason}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-destructive">{template.planError}</p>
        )}

        <div className="grid grid-cols-3 gap-2">
          <Figure icon={MousePointerClickIcon} label="Manual (estimate)" value={`${formatNumber(template.manualActions)} UI actions`} />
          <Figure icon={WorkflowIcon} label="WebIntentOS" value={plan ? `1 command → ${formatNumber(plan.steps.length)} steps` : "—"} hint={approvalSteps ? `+ ${approvalSteps} approval click${approvalSteps > 1 ? "s" : ""}` : undefined} />
          <Figure
            icon={TimerIcon}
            label="Measured average"
            value={formatDurationMs(runs.averageDurationMs) ?? "No runs yet"}
            hint={runs.completedRuns ? `${formatNumber(runs.completedRuns)} completed run${runs.completedRuns > 1 ? "s" : ""}${runs.completedRuns > 1 ? ` · ${formatDurationMs(runs.fastestMs)}–${formatDurationMs(runs.slowestMs)}` : ""}` : "No completed run matches this objective"}
          />
        </div>

        <details className="group rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground select-none group-open:mb-2">Manual path without WebIntentOS (estimate)</summary>
          <ol className="flex flex-col gap-1">
            {baseline.manual.map((action, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="w-5 text-end font-mono text-xs text-muted-foreground tabular-nums">{index + 1}.</span>
                <span className="flex-1">{action.label}</span>
                <span className="font-mono text-[10px] text-muted-foreground uppercase">{KIND_LABEL[action.kind]}</span>
              </li>
            ))}
          </ol>
          {baseline.caveat && <p className="mt-2 text-xs text-muted-foreground">{baseline.caveat}</p>}
        </details>
      </CardContent>
      <CardFooter className="justify-between gap-2">
        <span className="text-xs text-muted-foreground">{command ? (plan?.source === "template" ? "Deterministic template" : "") : MISSING_RECORD[baseline.needs ?? ""]}</span>
        {command && (
          <Button size="sm" render={<Link href={`/studio?prompt=${encodeURIComponent(command)}`} />} nativeButton={false}>
            <PlayIcon data-icon="inline-start" />
            Run in Studio
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}

function Figure({ icon: Icon, label, value, hint }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted/50 p-2.5">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </span>
      <span className="text-sm font-medium tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}
