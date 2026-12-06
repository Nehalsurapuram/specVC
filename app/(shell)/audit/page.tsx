import type { Metadata } from "next"
import { Suspense } from "react"

import { AuditPage } from "@/features/audit/audit-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Audit Logs" }

export default async function Page() {
  await requirePage("audit:read")
  return (
    <Suspense>
      <AuditPage />
    </Suspense>
  )
}
