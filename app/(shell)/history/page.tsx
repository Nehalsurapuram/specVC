import type { Metadata } from "next"
import { Suspense } from "react"

import { HistoryPage } from "@/features/history/history-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Execution History" }

export default async function Page() {
  await requirePage("workflows:execute")
  return (
    <Suspense>
      <HistoryPage />
    </Suspense>
  )
}
