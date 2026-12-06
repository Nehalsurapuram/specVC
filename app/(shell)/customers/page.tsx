import type { Metadata } from "next"
import { Suspense } from "react"

import { CustomersPage } from "@/features/customers/customers-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Customers" }

export default async function Page() {
  await requirePage("customers:read")
  return (
    <Suspense>
      <CustomersPage />
    </Suspense>
  )
}
