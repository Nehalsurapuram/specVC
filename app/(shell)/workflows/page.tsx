import type { Metadata } from "next"
import { Suspense } from "react"

import { toolDocsByModule } from "@/features/workflows/tool-docs"
import { WORKFLOW_TABS } from "@/features/workflows/tabs"
import { WorkflowsPage } from "@/features/workflows/workflows-page"
import { can } from "@/lib/auth/actor"
import { requirePage } from "@/lib/auth/guard"
import { getDb } from "@/lib/db"
import { completedRunCount, templateSummaries } from "@/lib/metrics/templates"

export const metadata: Metadata = { title: "Workflows" }

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage("workflows:execute")
  const raw = (await searchParams).tab
  const requested = Array.isArray(raw) ? raw[0] : raw
  const tab = WORKFLOW_TABS.find((value) => value === requested) ?? "templates"
  const scopeAll = can(actor, "workflows:read_all")
  const db = await getDb()
  const [templates, allCompletedRuns] = await Promise.all([templateSummaries(db, new Date(), scopeAll ? null : actor.id), completedRunCount(db, scopeAll ? null : actor.id)])
  return (
    <Suspense>
      <WorkflowsPage tab={tab} templates={templates} toolGroups={toolDocsByModule()} scopeAll={scopeAll} allCompletedRuns={allCompletedRuns} />
    </Suspense>
  )
}
