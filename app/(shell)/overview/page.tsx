import type { Metadata } from "next"

import { OverviewPage } from "@/features/overview/overview-page"
import { can } from "@/lib/auth/actor"
import { requirePage } from "@/lib/auth/guard"
import { getDb } from "@/lib/db"
import { overviewData, parseRange } from "@/lib/queries/overview"

export const metadata: Metadata = { title: "Overview" }

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage("dashboard:read")
  const range = parseRange((await searchParams).range)
  const now = new Date()
  const data = await overviewData(await getDb(), range, now, can(actor, "workflows:read_all") ? null : actor.id)
  return <OverviewPage data={data} actor={actor} now={now} />
}
