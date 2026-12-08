import { SparklesIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import type { TemplateSummary } from "@/lib/metrics/templates"

import { EfficiencyTab } from "./efficiency-tab"
import { TemplatesTab } from "./templates-tab"
import type { ToolDoc } from "./tool-docs"
import { ToolsTab } from "./tools-tab"
import type { WorkflowsTab } from "./tabs"
import { WorkflowTabs } from "./workflow-tabs"

export function WorkflowsPage({ tab, templates, toolGroups, scopeAll, allCompletedRuns }: { tab: WorkflowsTab; templates: TemplateSummary[]; toolGroups: { module: string; tools: ToolDoc[] }[]; scopeAll: boolean; allCompletedRuns: number }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Workflows"
        description="The objectives WebIntentOS plans with deterministic templates, how they compare with doing the work by hand, and the registered tools every plan is built from."
        actions={
          <Button render={<Link href="/studio" />} nativeButton={false}>
            <SparklesIcon data-icon="inline-start" />
            Intent Studio
          </Button>
        }
      />
      <WorkflowTabs initial={tab} templates={<TemplatesTab templates={templates} scopeAll={scopeAll} />}
        efficiency={
          <EfficiencyTab
            scopeAll={scopeAll}
            allCompletedRuns={allCompletedRuns}
            items={templates.map((template) => ({
              id: template.baseline.id,
              title: template.baseline.title,
              command: template.command,
              manualActions: template.manualActions,
              completedRuns: template.runs.completedRuns,
              averageInteractions: template.runs.averageInteractions,
              averageDurationMs: template.runs.averageDurationMs,
              averageBackendActions: template.runs.averageBackendActions,
              recoveredSteps: template.runs.recoveredSteps,
              recoveredRuns: template.runs.recoveredRuns,
            }))}
          />
        }
        tools={<ToolsTab groups={toolGroups} />} />
    </div>
  )
}
