import type { Metadata } from "next"
import { Suspense } from "react"

import { TicketsPage } from "@/features/tickets/tickets-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Support Tickets" }

export default async function Page() {
  await requirePage("tickets:read")
  return (
    <Suspense>
      <TicketsPage />
    </Suspense>
  )
}
