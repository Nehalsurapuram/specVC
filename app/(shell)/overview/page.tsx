import type { Metadata } from "next"

import { OverviewPage } from "@/features/overview/overview-page"
import { can } from "@/lib/auth/actor"
import { requirePage } from "@/lib/auth/guard"
import { getDb } from "@/lib/db"
import { dashboardData, latestTransactions } from "@/lib/queries/dashboard"
import { parseRange } from "@/lib/queries/overview"

export const metadata: Metadata = { title: "Overview" }

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage("dashboard:read")
  const range = parseRange((await searchParams).range)
  const db = await getDb()
  const canReadTransactions = can(actor, "transactions:read")
  const [data, transactions] = await Promise.all([
    dashboardData(db, range, new Date(), can(actor, "workflows:read_all") ? null : actor.id),
    // Only roles that may read transactions receive them.
    canReadTransactions ? latestTransactions(db) : Promise.resolve([]),
  ])
  return (
    <OverviewPage
      data={data}
      transactions={transactions}
      access={{
        firstName: actor.name.split(" ")[0] || actor.name,
        orders: can(actor, "orders:read"),
        transactions: canReadTransactions,
        tickets: can(actor, "tickets:read"),
        inventory: can(actor, "inventory:read"),
        runWorkflows: can(actor, "workflows:execute"),
      }}
    />
  )
}
