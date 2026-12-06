import { SparklesIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import type { TemplateSummary } from "@/lib/metrics/templates"

import { TemplatesTab } from "./templates-tab"
import type { ToolDoc } from "./tool-docs"
import { ToolsTab } from "./tools-tab"
import { WorkflowTabs, type WorkflowsTab } from "./workflow-tabs"

export function WorkflowsPage({ tab, templates, toolGroups, scopeAll }: { tab: WorkflowsTab; templates: TemplateSummary[]; toolGroups: { module: string; tools: ToolDoc[] }[]; scopeAll: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Workflows"
        description="The objectives WebIntentOS plans with deterministic templates, and the registered tools every plan is built from."
        actions={
          <Button render={<Link href="/studio" />} nativeButton={false}>
            <SparklesIcon data-icon="inline-start" />
            Intent Studio
          </Button>
        }
      />
      <WorkflowTabs initial={tab} templates={<TemplatesTab templates={templates} scopeAll={scopeAll} />} tools={<ToolsTab groups={toolGroups} />} />
    </div>
  )
}
