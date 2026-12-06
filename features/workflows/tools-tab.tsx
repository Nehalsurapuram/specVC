import { CheckIcon, MinusIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { RISK_TONE } from "@/features/intent/status"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { formatDurationMs } from "@/lib/metrics/format"
import { cn } from "@/lib/utils"

import type { SchemaField, ToolDoc } from "./tool-docs"

const MODULE_TITLE: Record<string, string> = {
  transactions: "Transactions",
  customers: "Customers",
  orders: "Orders",
  inventory: "Inventory",
  products: "Products",
  tickets: "Support tickets",
  reports: "Reports",
  tasks: "Tasks",
  dashboard: "Dashboard",
  navigation: "Navigation",
}

const KIND_HINT: Record<ToolDoc["kind"], string> = {
  read: "Reads stored records",
  write: "Changes business data: idempotency key, verification",
  ui: "Changes only what the user sees",
}

export function ToolsTab({ groups }: { groups: { module: string; tools: ToolDoc[] }[] }) {
  const total = groups.reduce((sum, group) => sum + group.tools.length, 0)
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        The {total} registered tools are the only operations a workflow can perform. This page is generated from the tool registry, so it always matches what runs. Risk, permissions and confirmation come from here, never from the model.
      </p>
      <nav aria-label="Modules" className="flex flex-wrap gap-1.5">
        {groups.map((group) => (
          <a key={group.module} href={`#module-${group.module}`} className="rounded-md border px-2 py-1 text-xs hover:bg-muted">
            {MODULE_TITLE[group.module] ?? group.module} <span className="text-muted-foreground tabular-nums">{group.tools.length}</span>
          </a>
        ))}
      </nav>
      {groups.map((group) => (
        <section key={group.module} id={`module-${group.module}`} className="flex scroll-mt-20 flex-col gap-3">
          <h2 className="font-heading text-lg font-semibold tracking-tight">{MODULE_TITLE[group.module] ?? group.module}</h2>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {group.tools.map((tool) => (
              <ToolCard key={tool.name} tool={tool} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function ToolCard({ tool }: { tool: ToolDoc }) {
  const retry = tool.retry.maxAttempts <= 1 ? "No retry (1 attempt)" : `Up to ${tool.retry.maxAttempts} attempts, backoff ${formatDurationMs(tool.retry.baseDelayMs)} → ${formatDurationMs(tool.retry.maxDelayMs)}`
  return (
    <Card id={`tool-${tool.name}`} className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="font-mono text-sm">{tool.name}</CardTitle>
        <CardDescription>{tool.title}</CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-1.5">
          <Badge variant="outline" title={KIND_HINT[tool.kind]}>
            {tool.kind}
          </Badge>
          <StatusBadge tone={RISK_TONE[tool.risk] ?? "neutral"}>{tool.risk} risk</StatusBadge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <p className="text-muted-foreground">{tool.description}</p>
        <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5">
          <Row label="Permissions">
            {tool.permissions.length ? (
              <span className="flex flex-wrap gap-1">
                {tool.permissions.map((permission) => (
                  <code key={permission} className="rounded bg-muted px-1 font-mono text-xs">
                    {permission}
                  </code>
                ))}
              </span>
            ) : (
              <span className="text-muted-foreground">None of its own</span>
            )}
            {tool.inputPermissionRule && <span className="block text-xs text-muted-foreground">{tool.inputPermissionRule}</span>}
          </Row>
          {tool.riskRule && <Row label="Risk by input">{tool.riskRule}</Row>}
          <Row label="Confirmation">
            <span className={cn(tool.confirmationAlways || tool.confirmationConditional ? "font-medium" : "text-muted-foreground")}>{tool.confirmation}</span>
          </Row>
          <Row label="Retry">{retry}</Row>
          <Row label="Timeout">{formatDurationMs(tool.timeoutMs)}</Row>
          <Row label="Verifies result">
            <YesNo value={tool.verifies} yes="Re-reads state after running" />
          </Row>
          <Row label="Compensation">
            <YesNo value={tool.compensates} yes="Can be undone on rollback" />
          </Row>
        </dl>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Input</span>
          {tool.fields.length ? (
            <ul className="flex flex-col divide-y rounded-lg border">
              {tool.fields.map((field) => (
                <FieldRow key={field.name} field={field} />
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">No input</span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

function YesNo({ value, yes }: { value: boolean; yes: string }) {
  return value ? (
    <span className="inline-flex items-center gap-1">
      <CheckIcon className="size-3.5 text-success" aria-hidden />
      {yes}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <MinusIcon className="size-3.5" aria-hidden />
      No
    </span>
  )
}

function FieldRow({ field, nested = false }: { field: SchemaField; nested?: boolean }) {
  return (
    <li className={cn("flex flex-col gap-1 px-2.5 py-1.5", nested && "border-s ps-2.5")}>
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-xs">
        <span className="font-medium">
          {field.name}
          {field.required ? "" : "?"}
        </span>
        <span className="text-info">
          {field.type}
          {field.nullable ? " | null" : ""}
        </span>
        {field.defaultValue !== null && <span className="text-muted-foreground">= {field.defaultValue}</span>}
        {field.constraints.map((constraint) => (
          <span key={constraint} className="text-muted-foreground">
            {constraint}
          </span>
        ))}
      </span>
      {field.enumValues && (
        <span className="flex flex-wrap gap-1">
          {field.enumValues.map((value) => (
            <code key={value} className="rounded bg-muted px-1 font-mono text-[11px]">
              {value}
            </code>
          ))}
        </span>
      )}
      {field.children.length > 0 && (
        <ul className="flex flex-col">
          {field.children.map((child) => (
            <FieldRow key={child.name} field={child} nested />
          ))}
        </ul>
      )}
    </li>
  )
}
