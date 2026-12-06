import type { Metadata } from "next"
import { Suspense } from "react"

import { ReportsPage } from "@/features/reports/reports-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Reports" }

export default async function Page() {
  await requirePage("reports:read")
  return (
    <Suspense>
      <ReportsPage />
    </Suspense>
  )
}
