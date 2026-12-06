"use client"

import { BookOpenIcon, LayoutTemplateIcon } from "lucide-react"
import { useSearchParams } from "next/navigation"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export type WorkflowsTab = "templates" | "tools"

/**
 * Both panels are rendered on the server; switching only rewrites `?tab=`
 * (Next keeps useSearchParams in step with history.replaceState), so a
 * workflow that navigates to `/workflows?tab=tools` lands on the right tab.
 */
export function WorkflowTabs({ initial, templates, tools }: { initial: WorkflowsTab; templates: React.ReactNode; tools: React.ReactNode }) {
  const searchParams = useSearchParams()
  const param = searchParams.get("tab")
  const tab: WorkflowsTab = param === "tools" || param === "templates" ? param : initial

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        const params = new URLSearchParams(searchParams.toString())
        params.set("tab", String(value))
        window.history.replaceState(null, "", `?${params.toString()}`)
      }}
      className="gap-4"
    >
      <TabsList>
        <TabsTrigger value="templates">
          <LayoutTemplateIcon />
          Templates
        </TabsTrigger>
        <TabsTrigger value="tools">
          <BookOpenIcon />
          Tools
        </TabsTrigger>
      </TabsList>
      <TabsContent value="templates">{templates}</TabsContent>
      <TabsContent value="tools">{tools}</TabsContent>
    </Tabs>
  )
}
